import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AgentAnswer, Citation, TokenUsage } from '../agent/agent.types';
import type { EmittedAgentEvent } from '../agent/events';
import type { PersistedRun, RunSpan } from '../common/types/trace.types';
import { TRACE_REPOSITORY } from '../repositories/ports/tokens';
import type { TraceRepository } from '../repositories/ports/trace.repository';

export interface TraceInput {
  runId: string;
  sessionId: string;
  question: string;
  startedAt: string;
  status: 'finished' | 'failed';
  answer: AgentAnswer | null;
  citations: Citation[];
  events: EmittedAgentEvent[];
  usage: TokenUsage;
  costUsd: number | null;
  latencyMs: number;
  models: string[];
  error: string | null;
  /** Node and model spans from the run context; tool spans are derived here. */
  spans: RunSpan[];
  rootSpanId: string;
}

/**
 * Persists a finished run and its span tree. Node and model timings come from the run
 * context (the event contract carries neither); tool spans are derived from events.
 */
@Injectable()
export class TraceCollector {
  private readonly logger = new Logger(TraceCollector.name);

  constructor(@Inject(TRACE_REPOSITORY) private readonly traces: TraceRepository) {}

  // Never throws: a lost trace must not fail the request it describes.
  async record(input: TraceInput): Promise<void> {
    try {
      const finishedAt = new Date(Date.parse(input.startedAt) + input.latencyMs).toISOString();

      const run: PersistedRun = {
        runId: input.runId,
        sessionId: input.sessionId,
        question: input.question,
        startedAt: input.startedAt,
        finishedAt,
        status: input.status,
        answer: input.answer,
        citations: input.citations,
        events: input.events,
        usage: input.usage,
        costUsd: input.costUsd,
        latencyMs: input.latencyMs,
        models: input.models,
        error: input.error,
      };

      const root: RunSpan = {
        spanId: input.rootSpanId,
        parentSpanId: null,
        name: 'agent_run',
        kind: 'run',
        startedAt: input.startedAt,
        endedAt: finishedAt,
        durationMs: input.latencyMs,
        error: input.error,
        attributes: {
          question: input.question,
          status: input.status,
          models: input.models,
          inputTokens: input.usage.inputTokens,
          outputTokens: input.usage.outputTokens,
          costUsd: input.costUsd,
        },
      };

      const nodeSpans = input.spans.filter((span) => span.kind === 'node');
      const toolSpans = deriveToolSpans(input.events, nodeSpans, input.rootSpanId);

      await this.traces.save(run, [root, ...input.spans, ...toolSpans]);
    } catch (error) {
      this.logger.warn(
        `Could not persist trace for run ${input.runId}: ${
          error instanceof Error ? error.message : error
        }`,
      );
    }
  }
}

// Keyed by subQuestionId: concurrent sub-questions often call the same tool.
function deriveToolSpans(
  events: EmittedAgentEvent[],
  nodeSpans: RunSpan[],
  rootSpanId: string,
): RunSpan[] {
  const pending = new Map<string, EmittedAgentEvent & { type: 'tool_started' }>();
  const spans: RunSpan[] = [];

  for (const event of events) {
    if (event.type === 'tool_started') {
      pending.set(event.subQuestionId, event);
      continue;
    }
    if (event.type !== 'tool_finished') continue;

    const started = pending.get(event.subQuestionId);
    pending.delete(event.subQuestionId);

    // `started` can be missing from a truncated event list; back-date rather than drop the span.
    const endedAtMs = Date.parse(event.ts);
    const startedAtMs = started ? Date.parse(started.ts) : endedAtMs - event.latencyMs;

    spans.push({
      spanId: randomUUID(),
      parentSpanId: enclosingNodeSpanId(nodeSpans, startedAtMs) ?? rootSpanId,
      name: event.tool,
      kind: 'tool',
      startedAt: new Date(startedAtMs).toISOString(),
      endedAt: new Date(endedAtMs).toISOString(),
      durationMs: event.latencyMs,
      error: event.error ?? null,
      attributes: {
        subQuestionId: event.subQuestionId,
        query: started?.input,
        evidenceCount: event.evidenceIds.length,
      },
    });
  }

  return spans;
}

// Matched by time interval, not name: `execute` runs once per hop.
// Timestamps have millisecond resolution, so one node can end in the same millisecond the
// next starts. The latest-starting match is the node actually running.
function enclosingNodeSpanId(nodeSpans: RunSpan[], atMs: number): string | null {
  let match: RunSpan | null = null;
  for (const span of nodeSpans) {
    const start = Date.parse(span.startedAt);
    if (start <= atMs && atMs <= Date.parse(span.endedAt)) {
      if (!match || start >= Date.parse(match.startedAt)) match = span;
    }
  }
  return match?.spanId ?? null;
}
