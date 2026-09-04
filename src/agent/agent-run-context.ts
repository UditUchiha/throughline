import { randomUUID } from 'node:crypto';
import type { LangGraphRunnableConfig } from '@langchain/langgraph';
import type { ChatResult } from '../ai/llm/llm.types';
import type { TokenUsage } from './agent.types';
import type { AgentEvent, AgentEventSink } from './events';
import type { RunSpan } from '../common/types/trace.types';

/**
 * Per-run plumbing that is not graph state. None of it is serialisable or belongs
 * in a checkpoint, so it travels through LangGraph's `configurable` bag.
 */
export interface AgentRunContext {
  runId: string;
  sessionId: string;
  sink: AgentEventSink;
  signal: AbortSignal;
  /** Mutable so every node in the run shares one monotonic sequence. */
  counter: { seq: number };
  usage: TokenUsage & { costUsd: number | null };
  /** Every distinct `provider/model` that served the run; failover can switch vendor mid-run. */
  models: string[];
  /**
   * Node and model spans, which are not on the event contract; `TraceCollector`
   * merges them with the tool spans derived from events.
   */
  spans: RunSpan[];
  /** Parent for a model call made outside any node. */
  rootSpanId: string;
  activeNodeSpanId: string | null;
}

export const AGENT_RUN_CONTEXT = 'agentRunContext';

function isAgentRunContext(value: unknown): value is AgentRunContext {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<AgentRunContext>;
  return typeof candidate.runId === 'string' && typeof candidate.sink === 'function';
}

/**
 * Every event both streams now (SSE) and persists into state for
 * `GET /agent/runs/:runId`, hence the live `emit` plus the accumulated list.
 */
export function createEmitter(config: LangGraphRunnableConfig): {
  emit: (event: AgentEvent) => void;
  events: AgentEvent[];
} {
  const context = getRunContext(config);
  const events: AgentEvent[] = [];

  return {
    events,
    emit(event: AgentEvent) {
      events.push(event);
      context.sink({ ...event, seq: context.counter.seq++, ts: new Date().toISOString() });
    },
  };
}

/**
 * Folds one model call's usage into the run total and records it as a span.
 * One unpriced call makes the run's cost `null`: a model missing from
 * `model-prices.ts` has an unknown cost, not a free one.
 */
export function recordUsage(config: LangGraphRunnableConfig, result: ChatResult): void {
  const context = getRunContext(config);
  const { usage, models } = context;

  const served = `${result.provider}/${result.model}`;
  if (!models.includes(served)) models.push(served);

  usage.inputTokens += result.usage.inputTokens;
  usage.outputTokens += result.usage.outputTokens;
  usage.costUsd =
    result.costUsd === null || usage.costUsd === null ? null : usage.costUsd + result.costUsd;

  // Back-dated: this runs as the call returns, so `now` is its end, not its start.
  const endedAt = Date.now();
  context.spans.push({
    spanId: randomUUID(),
    parentSpanId: context.activeNodeSpanId ?? context.rootSpanId,
    name: served,
    kind: 'llm',
    startedAt: new Date(endedAt - result.latencyMs).toISOString(),
    endedAt: new Date(endedAt).toISOString(),
    durationMs: result.latencyMs,
    error: null,
    attributes: {
      provider: result.provider,
      model: result.model,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      costUsd: result.costUsd,
    },
  });
}

/**
 * Times one graph node, returning the function that closes the span. Recorded
 * rather than inferred from `*_done` ordering, which breaks once `reflect` loops
 * back into `execute`.
 */
export function beginNodeSpan(
  config: LangGraphRunnableConfig,
  name: string,
): (error?: unknown) => void {
  const context = getRunContext(config);
  const spanId = randomUUID();
  const startedAt = Date.now();
  const parentSpanId = context.rootSpanId;

  context.activeNodeSpanId = spanId;

  return (error?: unknown) => {
    const endedAt = Date.now();
    context.spans.push({
      spanId,
      parentSpanId,
      name,
      kind: 'node',
      startedAt: new Date(startedAt).toISOString(),
      endedAt: new Date(endedAt).toISOString(),
      durationMs: endedAt - startedAt,
      error: error === undefined ? null : describeError(error),
      attributes: {},
    });
    // Nodes run one at a time (tools fan out inside `execute`), so clearing is
    // enough; parallel branches would need a stack.
    context.activeNodeSpanId = null;
  };
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function getRunContext(config: LangGraphRunnableConfig): AgentRunContext {
  // `configurable` is Record<string, any>; narrow through `unknown`.
  const candidate: unknown = config.configurable?.[AGENT_RUN_CONTEXT];
  if (!isAgentRunContext(candidate)) {
    throw new Error(
      'Agent run context missing from graph config — the graph must be invoked through AgentGraphService.run()',
    );
  }
  return candidate;
}
