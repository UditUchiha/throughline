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

/** What the run is doing right now, as a phrase that can end in an ellipsis. */
export function currentActivity(view: RunView): string {
  if (!view.triage) return 'Reading the question';
  if (view.streamedText) return 'Writing the answer';

  const calls = view.toolCalls;
  if (calls.length === 0) {
    return view.triage.complexity === 'complex' && view.plannedAtMs === null
      ? 'Splitting the question into searches'
      : 'Searching';
  }

  const running = calls.filter((call) => call.latencyMs === null);
  if (running.length > 0) return `Searching ${listWords(searchedSources(running))}`;

  const rounds = Math.max(...calls.map((call) => call.hop)) + 1;
  if (view.reflections.length < rounds) return 'Checking whether anything is missing';
  return view.reflections.at(-1)?.gapFound ? 'Searching again' : 'Writing the answer';
}
