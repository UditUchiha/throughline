import { fetchRun } from './api';
import type { TraceRun } from './trace';

let saved: Promise<TraceRun[]> | undefined;

/** Test runs that ship with the site (`pnpm export:runs`), so they open while the API is asleep. */
export function savedRuns(): Promise<TraceRun[]> {
  saved ??= fetch('/runs.json')
    .then((response) => {
      if (!response.ok) throw new Error(`The saved runs did not load (${response.status}).`);
      return response.json() as Promise<TraceRun[]>;
    })
    .catch((error: unknown) => {
      saved = undefined; // Or one dropped connection would last until the page is reloaded.
      throw error;
    });
  return saved;
}

/** A saved run, or one asked live, which only its own link opens. */
export async function loadTrace(runId: string, signal?: AbortSignal): Promise<TraceRun> {
  const known = (await savedRuns()).find((run) => run.runId === runId);
  if (known) return known;
  const { run, spans } = await fetchRun(runId, signal);
  return {
    runId: run.runId,
    question: run.question,
    startedAt: run.startedAt,
    status: run.status,
    latencyMs: run.latencyMs,
    inputTokens: run.usage.inputTokens,
    outputTokens: run.usage.outputTokens,
    costUsd: run.costUsd,
    models: run.models,
    answer: run.answer?.text ?? null,
    error: run.error,
    spans,
  };
}
