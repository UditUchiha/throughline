import type { RunSpan, StoredRun } from './api';
import { searchedPlace } from './narrate';

export interface TimelineRow {
  id: string;
  label: string;
  detail: string | null;
  /** Share of the whole run, 0 to 100. */
  startPercent: number;
  widthPercent: number;
  durationMs: number;
  error: string | null;
}

const STEP_LABELS: Record<string, string> = {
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

/** One row per step, except that searches get a row each because they run side by side. */
export function timelineRows(run: StoredRun, spans: RunSpan[]): TimelineRow[] {
  const startedAt = Date.parse(run.startedAt);
  const percent = (ms: number) =>
    run.latencyMs > 0 ? Math.min(Math.max((ms / run.latencyMs) * 100, 0), 100) : 0;

  const row = (span: RunSpan, label: string, detail: string | null): TimelineRow => {
    const startPercent = percent(Date.parse(span.startedAt) - startedAt);
    return {
      id: span.spanId,
      label,
      detail,
      startPercent,
      widthPercent: Math.min(percent(span.durationMs), 100 - startPercent),
      durationMs: span.durationMs,
      error: span.error,
    };
  };

  return spans
    .filter((span) => span.kind === 'node')
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
    .flatMap((node) => {
      const children = spans.filter((span) => span.parentSpanId === node.spanId);
      const searches = children.filter((span) => span.kind === 'tool');
      if (searches.length > 0) {
        return searches.map((search) =>
          row(search, `Searched ${searchedPlace(search.name)}`, text(search.attributes.query)),
        );
      }
      if (node.durationMs < NEGLIGIBLE_MS && !node.error) return [];
      return [row(node, STEP_LABELS[node.name] ?? node.name, modelCalls(children))];
    });
}

/** "gemini/gemini-3.5-flash", or a count when a step needed more than one call. */
function modelCalls(children: RunSpan[]): string | null {
  const calls = children.filter((span) => span.kind === 'llm');
  if (calls.length === 0) return null;
  const models = [...new Set(calls.map((call) => call.name))].join(', ');
  if (calls.length === 1) return models;
  const failed = calls.filter((call) => call.error).length;
  return `${calls.length} model calls${failed > 0 ? `, ${failed} failed` : ''}: ${models}`;
}

function text(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}
