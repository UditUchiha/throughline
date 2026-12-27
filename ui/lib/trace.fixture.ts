import type { RunSpan } from './api';
import type { TraceRun } from './trace';

const START = '2026-12-01T10:00:00.000Z';

export function makeSpan(
  spanId: string,
  kind: RunSpan['kind'],
  name: string,
  offsetMs: number,
  durationMs: number,
  extra: Partial<RunSpan> = {},
): RunSpan {
  return {
    spanId,
    parentSpanId: null,
    kind,
    name,
    startedAt: new Date(Date.parse(START) + offsetMs).toISOString(),
    durationMs,
    error: null,
    attributes: {},
    ...extra,
  };
}

export function makeRun(extra: Partial<TraceRun> = {}): TraceRun {
  return {
    runId: 'run',
    question: 'Who owns billing?',
    startedAt: START,
    status: 'finished',
    latencyMs: 10_000,
    inputTokens: 1000,
    outputTokens: 100,
    costUsd: 0.001,
    models: ['gemini/flash'],
    answer: 'Amara Chen [1].',
    error: null,
    spans: [],
    ...extra,
  };
}
