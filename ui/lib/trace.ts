import type { RunSpan } from './api';
import { lineFor, type Line } from './lines';
import { searchedPlace } from './narrate';
import { formatTokens, sourceForTool } from './presentation';
import { plural, shortSeconds } from './run-steps';

/** One run with the timing of every step, search and model call. */
export interface TraceRun {
  runId: string;
  question: string;
  startedAt: string;
  status: 'finished' | 'failed';
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  /** Null when a model's price is unknown, which is not the same as free. */
  costUsd: number | null;
  models: string[];
  answer: string | null;
  error: string | null;
  spans: RunSpan[];
}

export const STEP_LABELS: Record<string, string> = {
  recall: 'Read the conversation so far',
  triage: 'Judged the question',
  plan: 'Planned the searches',
  execute: 'Searched',
  reflect: 'Checked for gaps',
  synthesize: 'Wrote the answer',
  remember: 'Kept the exchange',
};

/** Bookkeeping steps finish in a millisecond or two; a bar for one says nothing. */
const NEGLIGIBLE_MS = 10;

/** About one step in thirteen of the saved runs takes longer. */
export const SLOW_STEP_MS = 10_000;

export interface TraceRow {
  id: string;
  /** 0 for a step, 1 for a search or model call inside it. */
  depth: 0 | 1;
  kind: RunSpan['kind'];
  label: string;
  /** What a search looked for. */
  query: string | null;
  line: Line;
  startMs: number;
  durationMs: number;
  slow: boolean;
  error: string | null;
  facts: [string, string][];
}

export function isSlow(span: RunSpan): boolean {
  return span.kind === 'node' && span.durationMs > SLOW_STEP_MS;
}

/** Each step in order, followed by the searches and model calls that ran inside it. */
export function traceRows(run: TraceRun): { rows: TraceRow[]; hidden: number } {
  const startOf = (span: RunSpan) => Date.parse(span.startedAt) - Date.parse(run.startedAt);
  const inOrder = [...run.spans].sort((a, b) => startOf(a) - startOf(b));
  const row = (span: RunSpan, depth: 0 | 1): TraceRow => ({
    id: span.spanId,
    depth,
    kind: span.kind,
    label: labelOf(span),
    query: typeof span.attributes.query === 'string' ? span.attributes.query : null,
    line: span.kind === 'tool' ? lineFor(sourceForTool(span.name)) : 'all',
    startMs: Math.max(startOf(span), 0),
    durationMs: span.durationMs,
    slow: isSlow(span),
    error: span.error,
    facts: factsOf(span),
  });

  const steps = new Set(run.spans.filter((span) => span.kind === 'node').map((s) => s.spanId));
  let hidden = 0;
  const rows = inOrder.flatMap((span) => {
    if (span.kind === 'run') return [];
    // Listed under its step below. A call made outside any step stands alone.
    if (span.parentSpanId !== null && steps.has(span.parentSpanId)) return [];
    const children = inOrder.filter((child) => child.parentSpanId === span.spanId);
    if (span.durationMs < NEGLIGIBLE_MS && !span.error && children.length === 0) {
      hidden += 1;
      return [];
    }
    return [row(span, 0), ...children.map((child) => row(child, 1))];
  });
  return { rows, hidden };
}

function labelOf(span: RunSpan): string {
  if (span.kind === 'tool') return `Searched ${searchedPlace(span.name)}`;
  if (span.kind === 'llm') return span.name.split('/').at(-1) ?? span.name;
  return STEP_LABELS[span.name] ?? span.name;
}

function factsOf({ kind, attributes }: RunSpan): [string, string][] {
  const count = (key: string) =>
    typeof attributes[key] === 'number' ? (attributes[key] as number) : null;
  const facts: [string, string | null][] =
    kind === 'llm'
      ? [
          ['Provider', typeof attributes.provider === 'string' ? attributes.provider : null],
          ['Tokens in', count('inputTokens')?.toLocaleString('en-GB') ?? null],
          ['Tokens out', count('outputTokens')?.toLocaleString('en-GB') ?? null],
          ['Cost', formatCost(count('costUsd'))],
        ]
      : [['Passages found', count('evidenceCount')?.toString() ?? null]];
  return facts.filter((fact): fact is [string, string] => fact[1] !== null);
}

export function formatCost(usd: number | null): string | null {
  return usd === null ? null : `$${usd.toFixed(4)}`;
}

export const SHOWS = ['all', 'failed', 'slow', 'repeated'] as const;
export type Show = (typeof SHOWS)[number];
export const SORTS = ['newest', 'slowest', 'dearest'] as const;
export type Sort = (typeof SORTS)[number];

/** Reads a value from the address, where anyone can type anything. */
export function oneOf<T extends string>(allowed: readonly T[], value: string | null): T {
  return allowed.find((item) => item === value) ?? allowed[0];
}

export function otherRuns(runs: TraceRun[], run: TraceRun): TraceRun[] {
  return runs.filter((other) => other.runId !== run.runId && other.question === run.question);
}

export function selectRuns(
  runs: TraceRun[],
  { show, sort, text }: { show: Show; sort: Sort; text: string },
): TraceRun[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = {
    all: () => true,
    failed: (run: TraceRun) => run.status === 'failed' || run.spans.some((span) => span.error),
    slow: (run: TraceRun) => run.spans.some(isSlow),
    repeated: (run: TraceRun) => otherRuns(runs, run).length > 0,
  }[show];
  const by = {
    newest: (a: TraceRun, b: TraceRun) => Date.parse(b.startedAt) - Date.parse(a.startedAt),
    slowest: (a: TraceRun, b: TraceRun) => b.latencyMs - a.latencyMs,
    dearest: (a: TraceRun, b: TraceRun) => (b.costUsd ?? 0) - (a.costUsd ?? 0),
  }[sort];
  return runs
    .filter(
      (run) => matches(run) && words.every((word) => run.question.toLowerCase().includes(word)),
    )
    .sort(by);
}

export interface Comparison {
  name: string;
  a: string;
  b: string;
  /** Second run against the first; null when they are equal or one is unknown. */
  change: string | null;
}

/** What each run used, then how long each kind of step took in it. */
export function compareRuns(
  a: TraceRun,
  b: TraceRun,
): { totals: Comparison[]; steps: Comparison[] } {
  const compare = (
    name: string,
    valueOf: (run: TraceRun) => number | null,
    format: (value: number) => string,
    less = 'less',
  ): Comparison => {
    const [left, right] = [valueOf(a), valueOf(b)];
    const change = left === null || right === null ? null : right - left;
    // Two values that read the same are not worth calling different.
    const same = change === null || format(left ?? 0) === format(right ?? 0);
    return {
      name,
      a: left === null ? 'Unknown' : format(left),
      b: right === null ? 'Unknown' : format(right),
      change: same ? null : `${format(Math.abs(change))} ${change > 0 ? 'more' : less}`,
    };
  };
  const spans = (kind: RunSpan['kind']) => (run: TraceRun) =>
    run.spans.filter((span) => span.kind === kind).length;
  const stepMs = (name: string) => (run: TraceRun) =>
    run.spans
      .filter((span) => span.kind === 'node' && span.name === name)
      .reduce((sum, span) => sum + span.durationMs, 0);

  return {
    totals: [
      compare('Time', (run) => run.latencyMs, shortSeconds),
      compare('Of that, in model calls', modelMs, shortSeconds),
      compare('Searches', spans('tool'), String, 'fewer'),
      compare('Model calls', spans('llm'), String, 'fewer'),
      compare('Tokens in', (run) => run.inputTokens, formatTokens),
      compare('Tokens out', (run) => run.outputTokens, formatTokens),
      compare(
        'Cost',
        (run) => run.costUsd,
        (usd) => formatCost(usd) ?? '',
      ),
    ],
    steps: Object.keys(STEP_LABELS)
      .filter((name) => Math.max(stepMs(name)(a), stepMs(name)(b)) >= NEGLIGIBLE_MS)
      .map((name) => compare(STEP_LABELS[name], stepMs(name), shortSeconds)),
  };
}

/** How long at least one model call was open. Two can run at once, so their times don't add up. */
function modelMs(run: TraceRun): number {
  let total = 0;
  let countedTo = 0;
  const calls = run.spans
    .filter((span) => span.kind === 'llm')
    .map((span) => ({ start: Date.parse(span.startedAt), ms: span.durationMs }))
    .sort((a, b) => a.start - b.start);
  for (const { start, ms } of calls) {
    total += Math.max(start + ms - Math.max(start, countedTo), 0);
    countedTo = Math.max(countedTo, start + ms);
  }
  return total;
}

/** "4 searches, 5 model calls". */
export function workDone(run: TraceRun): string {
  const count = (kind: RunSpan['kind']) => run.spans.filter((span) => span.kind === kind).length;
  return `${plural(count('tool'), 'search', 'searches')}, ${plural(count('llm'), 'model call')}`;
}

/** Whole seconds for the axis: about four marks, at 1, 2 or 5 times a power of ten. */
export function axisMarks(totalMs: number): number[] {
  const rough = totalMs / 4;
  const power = 10 ** Math.floor(Math.log10(Math.max(rough, 1)));
  const step = [1, 2, 5, 10].map((n) => n * power).find((size) => size >= rough) ?? power * 10;
  const marks: number[] = [];
  for (let at = 0; at <= totalMs; at += step) marks.push(at);
  return marks;
}
