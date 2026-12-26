import type { Evidence } from './agent-events';
import { lineFor, type Line } from './lines';
import { searchedPlace } from './narrate';
import { sourceForTool } from './presentation';
import type { RunView, ToolCall } from './run-state';

export interface SearchStep {
  key: string;
  title: string;
  /** "Every source", "Email", or a connector's name. */
  place: string;
  line: Line;
  /** `isNew` is false for one an earlier search had already found. */
  found: { evidence: Evidence; isNew: boolean }[];
  startMs: number;
  /** Null until it ends. In a run that was cut short, it stays null. */
  endMs: number | null;
  error: string | null;
}

export type RunStep =
  | {
      kind: 'think';
      stage: 'read' | 'plan' | 'check' | 'write';
      title: string;
      /** A few words, for a stop on the map. */
      short: string;
      details: string[];
      startMs: number;
      endMs: number | null;
    }
  /** Searches that ran at the same time. */
  | { kind: 'round'; searches: SearchStep[] };

/** A check this quick never asked the model: the run had used up its rounds of searching. */
const SKIPPED_CHECK_MS = 50;

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
export const numberWord = (count: number): string => NUMBERS[count] ?? String(count);
export const plural = (count: number, word: string, many = `${word}s`): string =>
  `${count} ${count === 1 ? word : many}`;

/** Evidence arrives in passages; a long document can hold several. */
export function documentsRead(evidence: Evidence[]): Evidence[] {
  const seen = new Set<string>();
  return evidence.filter(({ docId, evidenceId }) => {
    const id = docId ?? evidenceId;
    return !seen.has(id) && seen.add(id);
  });
}

export function citedDocuments(view: RunView): Evidence[] {
  const cited = new Set(view.citations.map((citation) => citation.evidenceId));
  return documentsRead(view.evidence.filter((item) => cited.has(item.evidenceId)));
}

/** What the agent did, in order, with when each part started and ended. */
export function runSteps(view: RunView): RunStep[] {
  const steps: RunStep[] = [];
  const { triage, plannedAtMs, toolCalls, reflections, answeredAtMs } = view;
  const complex = triage?.complexity === 'complex';

  steps.push({
    kind: 'think',
    stage: 'read',
    title: !triage
      ? 'Reading the question'
      : complex
        ? 'It needs more than one search'
        : 'It needs one search',
    short: 'One search',
    details: [...(complex && triage.reasoning ? [triage.reasoning] : []), ...recalled(view)],
    startMs: 0,
    endMs: triage?.atMs ?? null,
  });
  if (!triage) return steps;

  if (complex) {
    const planned = view.subQuestions.filter((sub) => sub.hop === 0).length;
    const endMs = plannedAtMs ?? toolCalls[0]?.startedAtMs ?? null;
    steps.push({
      kind: 'think',
      stage: 'plan',
      title:
        endMs === null
          ? 'Splitting it into searches'
          : planned > 1
            ? `Split into ${numberWord(planned)} searches, run at the same time`
            : 'Planned one search',
      short: planned > 1 ? `Split into ${numberWord(planned)}` : 'One search',
      details: [],
      startMs: triage.atMs,
      endMs,
    });
  }

  for (let hop = 0; ; hop++) {
    const calls = toolCalls.filter((call) => call.hop === hop);
    if (calls.length === 0) break;
    const searches = calls.map((call) => searchStep(view, call));
    steps.push({ kind: 'round', searches });
    if (searches.some((search) => search.endMs === null)) return steps;

    const startMs = Math.max(...searches.map((search) => search.endMs ?? 0));
    const check = reflections[hop] as (typeof reflections)[number] | undefined;
    // The answer can come without a check when a run is cut short.
    if (!check && answeredAtMs !== null) break;
    const followUps = toolCalls.filter((call) => call.hop === hop + 1).length;
    steps.push({
      kind: 'think',
      stage: 'check',
      title: !check
        ? hop > 0
          ? 'Checking again'
          : 'Checking whether anything is missing'
        : check.gapFound
          ? 'Something was missing, so it searched again'
          : check.atMs - startMs < SKIPPED_CHECK_MS && hop > 0
            ? `Stopped after ${numberWord(hop + 1)} rounds of searching`
            : hop > 0
              ? 'Checked again: nothing missing'
              : 'Checked for gaps: nothing missing',
      short: check?.gapFound ? 'Something missing' : 'Nothing missing',
      details:
        check?.gapFound && followUps > 0
          ? [
              `Planned ${followUps === 1 ? 'one follow-up search' : `${numberWord(followUps)} follow-up searches`}`,
            ]
          : [],
      startMs,
      endMs: check?.atMs ?? null,
    });
    if (!check) return steps;
    if (check.gapFound && followUps === 0) return steps;
  }

  const last = steps.at(-1);
  const startMs = last?.kind === 'think' ? (last.endMs ?? 0) : lastEnd(steps);
  if (last?.kind === 'think' && last.stage !== 'check' && answeredAtMs === null) return steps;
  steps.push({
    kind: 'think',
    stage: 'write',
    title:
      answeredAtMs === null
        ? 'Writing the answer'
        : view.answer?.abstained
          ? 'Found nothing that answers it, so it says so'
          : `Wrote the answer from ${plural(citedDocuments(view).length, 'document')}`,
    short: 'Answer',
    details: remembered(view),
    startMs,
    endMs: answeredAtMs,
  });
  return steps;
}

export function lastEnd(steps: RunStep[]): number {
  return Math.max(
    0,
    ...steps.flatMap((step) =>
      step.kind === 'round' ? step.searches.map((search) => search.endMs ?? 0) : (step.endMs ?? 0),
    ),
  );
}

function searchStep(view: RunView, call: ToolCall): SearchStep {
  const text = view.subQuestions.find((sub) => sub.id === call.subQuestionId)?.text ?? call.input;
  const place = searchedPlace(call.tool);
  return {
    key: call.key,
    title:
      text === view.question
        ? 'Your question, exactly as you wrote it'
        : text === view.resolvedQuestion?.resolved
          ? 'Your follow-up, written out in full'
          : text,
    place: place.charAt(0).toUpperCase() + place.slice(1),
    line: lineFor(sourceForTool(call.tool)),
    found: call.evidenceIds.flatMap((id) => {
      const evidence = view.evidence.find((item) => item.evidenceId === id);
      return evidence ? [{ evidence, isNew: evidence.retrievedBy === call.subQuestionId }] : [];
    }),
    startMs: call.startedAtMs,
    endMs: call.latencyMs === null ? null : call.startedAtMs + call.latencyMs,
    error: call.error,
  };
}

/** "Email: 5 documents, 3 new". */
export function searchNote(search: SearchStep, running: boolean): string {
  if (search.error) return `${search.place}: failed, ${search.error}`;
  if (search.endMs === null)
    return running ? `Searching ${lower(search.place)}` : `${search.place}: did not finish`;
  const fresh = search.found.filter((item) => item.isNew).length;
  const news = fresh === search.found.length ? '' : fresh > 0 ? `, ${fresh} new` : ', none new';
  return `${search.place}: ${plural(search.found.length, 'document')}${news}`;
}

/** "Every source" and "Email" are words; a connector's name keeps its capital. */
function lower(place: string): string {
  return ['Every source', 'Email', 'Chat', 'Notes'].includes(place) ? place.toLowerCase() : place;
}

/** A session turn is this conversation; anything else was kept from an earlier one. */
function recalled(view: RunView): string[] {
  const read = view.memory.filter((entry) => entry.direction === 'read');
  const facts = read.filter((entry) => entry.kind !== 'session_turn');
  return [
    ...(read.length > facts.length
      ? ['Looked back at the earlier questions in this conversation.']
      : []),
    ...facts.map((entry) => `Recalled from an earlier conversation: ${entry.text}`),
  ];
}

function remembered(view: RunView): string[] {
  return view.memory
    .filter((entry) => entry.direction === 'written' && entry.kind !== 'session_turn')
    .map((entry) => `Remembered for later conversations: ${entry.text}`);
}

/** "0.43 s", "8.6 s", "18 s". */
export function shortSeconds(ms: number): string {
  const seconds = ms / 1000;
  return `${seconds < 1 ? seconds.toFixed(2) : seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`;
}
