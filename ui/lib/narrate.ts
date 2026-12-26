import type { CorpusSource } from './agent-events';
import type { RunView, ToolCall } from './run-state';
import { connectorName, sourceForTool } from './presentation';

/** "chat and notes", "mail, chat and notes". */
export function listWords(words: string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

export function sourceName(source: CorpusSource | null): string {
  if (source === 'mail') return 'email';
  if (source === 'chat') return 'chat';
  if (source === 'notes') return 'notes';
  return source ?? 'every source';
}

/** The tools over the indexed documents; every other tool belongs to a connector. */
export function isCorpusTool(tool: string): boolean {
  return tool === 'all_sources_search' || sourceForTool(tool) !== null;
}

/** Where a tool looked. */
export function searchedPlace(tool: string): string {
  if (!isCorpusTool(tool)) return connectorName(tool.split('_')[0]);
  return sourceName(sourceForTool(tool));
}

export function searchedSources(calls: ToolCall[]): string[] {
  const names = [...new Set(calls.map((call) => searchedPlace(call.tool)))];
  if (!names.includes('every source')) return names;
  // Naming mail, chat or notes beside "every source" lists them twice; a connector is not in it.
  const connectors = calls
    .filter((call) => !isCorpusTool(call.tool))
    .map((call) => searchedPlace(call.tool));
  return ['every source', ...new Set(connectors)];
}

export function formatSeconds(ms: number | null): string {
  if (ms === null) return '';
  const seconds = ms / 1000;
  if (seconds < 10) return `${seconds.toFixed(1)} seconds`;
  return `${Math.round(seconds)} seconds`;
}

/** What the run is doing right now, as a phrase that can end in an ellipsis. */
export function currentActivity(view: RunView): string {
  if (!view.triage) return 'Reading the question';
  if (view.streamedText) return 'Writing the answer';

  const calls = view.toolCalls;
  if (calls.length === 0) {
    return view.triage.complexity === 'complex' && !view.planned
      ? 'Splitting the question into searches'
      : 'Searching';
  }

  const running = calls.filter((call) => call.latencyMs === null);
  if (running.length > 0) return `Searching ${listWords(searchedSources(running))}`;

  const rounds = Math.max(...calls.map((call) => call.hop)) + 1;
  if (view.reflections.length < rounds) return 'Checking whether anything is missing';
  return view.reflections.at(-1)?.gapFound ? 'Searching again' : 'Writing the answer';
}

/** One sentence that stands in for the whole process once the run is over. */
export function processSummary(view: RunView): string {
  const calls = view.toolCalls;
  const parts: string[] = [];
  const firstRound = calls.filter((call) => call.hop === 0);
  const sources = listWords(searchedSources(calls));

  if (calls.length === 0) {
    parts.push('Searched nothing');
  } else if (firstRound.length > 1) {
    parts.push(`Searched ${sources} in ${firstRound.length} parts`);
  } else {
    parts.push(`Searched ${sources}`);
  }

  const followUps = calls.filter((call) => call.hop > 0).length;
  if (followUps > 0) {
    parts.push(
      `went back for ${followUps === 1 ? 'one more search' : `${followUps} more searches`}`,
    );
  }

  const read = view.evidence.length;
  const cited = new Set(view.citations.map((citation) => citation.evidenceId)).size;
  const reading = `read ${read} ${read === 1 ? 'passage' : 'passages'}`;
  parts.push(cited > 0 ? `${reading} and cited ${cited}` : reading);

  const sentence = `${joinClauses(parts)}.`;
  return view.latencyMs === null
    ? sentence
    : `${sentence} It took ${formatSeconds(view.latencyMs)}.`;
}

function joinClauses(parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')}, then ${parts.at(-1)}`;
}
