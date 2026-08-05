import type { AgentAnswer, Citation, TokenUsage } from '../../agent/agent.types';
import type { EmittedAgentEvent } from '../../agent/events';

/**
 * - `run`   the whole request; the root span
 * - `node`  one LangGraph node (triage, plan, execute, reflect, synthesize)
 * - `tool`  one retrieval call
 * - `llm`   one model call
 */
export type SpanKind = 'run' | 'node' | 'tool' | 'llm';

export interface RunSpan {
  spanId: string;
  /** `null` only for the root. */
  parentSpanId: string | null;
  name: string;
  kind: SpanKind;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  /** Present when the span failed; `null` is a success, not "unknown". */
  error: string | null;
  /** Kind-specific detail — model and tokens for `llm`, evidence count for `tool`. */
  attributes: Record<string, unknown>;
}

// `events` is stored whole because GET /agent/runs/:runId returns a replayable run.
export interface PersistedRun {
  runId: string;
  sessionId: string;
  question: string;
  startedAt: string;
  finishedAt: string;
  status: 'finished' | 'failed';
  answer: AgentAnswer | null;
  citations: Citation[];
  events: EmittedAgentEvent[];
  usage: TokenUsage;
  costUsd: number | null;
  latencyMs: number;
  /** `provider/model`, first-use order. Empty when no model was called. */
  models: string[];
  /** Present when the run failed. */
  error: string | null;
}
