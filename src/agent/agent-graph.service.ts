import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  END,
  START,
  StateGraph,
  type BaseCheckpointSaver,
  type LangGraphRunnableConfig,
} from '@langchain/langgraph';
import { AppConfigService } from '../config/app-config.service';
import { GuardrailService } from '../guardrails/guardrail.service';
import type { GuardrailVerdict, RunContext } from '../guardrails/guardrail';
import { AGENT_CHECKPOINTER } from './checkpointing/agent-checkpointer';
import { CHECKPOINT_REPOSITORY } from '../repositories/ports/tokens';
import type { CheckpointRepository } from '../repositories/ports/checkpoint.repository';
import type { AgentAnswer } from './agent.types';
import { AGENT_RUN_CONTEXT, beginNodeSpan, type AgentRunContext } from './agent-run-context';
import { TraceCollector } from '../observability/trace-collector.service';
import type { AgentEvent, AgentEventSink, EmittedAgentEvent } from './events';
import { ExecuteNode } from './nodes/execute.node';
import { PlanNode } from './nodes/plan.node';
import { RecallNode } from './nodes/recall.node';
import { RememberNode } from './nodes/remember.node';
import { ReflectNode } from './nodes/reflect.node';
import { SynthesizeNode } from './nodes/synthesize.node';
import { TriageNode } from './nodes/triage.node';
import { AgentStateAnnotation, NEW_TURN_RESET, type AgentState } from './state';

export interface AgentRunOptions {
  question: string;
  sessionId?: string;
  /** Receives every event as it happens. Omit for a non-streaming run. */
  sink?: AgentEventSink;
  /** Caller-owned cancellation — a closed SSE connection, typically. */
  signal?: AbortSignal;
}

export interface AgentRunResult {
  runId: string;
  sessionId: string;
  question: string;
  answer: AgentAnswer;
  state: AgentState;
  events: EmittedAgentEvent[];
  usage: { inputTokens: number; outputTokens: number };
  costUsd: number | null;
  latencyMs: number;
  // Returned so the eval harness scores the verdicts the live pipeline produced.
  // Not on the event contract, which is frozen.
  guardrails: GuardrailVerdict[];
}

// Compiled once; everything per-run travels through `configurable` (see AgentRunContext).
@Injectable()
export class AgentGraphService {
  private readonly logger = new Logger(AgentGraphService.name);
  // Naming LangGraph's compiled-graph type by hand widens the state back to `unknown`.
  private readonly graph: ReturnType<AgentGraphService['build']>;

  constructor(
    private readonly config: AppConfigService,
    private readonly recallNode: RecallNode,
    private readonly triageNode: TriageNode,
    private readonly planNode: PlanNode,
    private readonly executeNode: ExecuteNode,
    private readonly reflectNode: ReflectNode,
    private readonly synthesizeNode: SynthesizeNode,
    private readonly rememberNode: RememberNode,
    private readonly guardrails: GuardrailService,
    private readonly traces: TraceCollector,
    @Inject(AGENT_CHECKPOINTER) private readonly checkpointer: BaseCheckpointSaver,
    @Inject(CHECKPOINT_REPOSITORY) private readonly checkpoints: CheckpointRepository,
  ) {
    this.graph = this.build();
  }

  private build() {
    // Tracing lives here so nodes stay unaware of it and a new node is traced by construction.
    const builder = new StateGraph(AgentStateAnnotation)
      .addNode('recall', (state, config) =>
        this.timed('recall', config, () => this.recallNode.run(state, config)),
      )
      .addNode('triage', (state, config) =>
        this.timed('triage', config, () => this.triageNode.run(state, config)),
      )
      .addNode('plan', (state, config) =>
        this.timed('plan', config, () => this.planNode.run(state, config)),
      )
      .addNode('execute', (state, config) =>
        this.timed('execute', config, () => this.executeNode.run(state, config)),
      )
      .addNode('reflect', (state, config) =>
        this.timed('reflect', config, () => this.reflectNode.run(state, config)),
      )
      .addNode('synthesize', (state, config) =>
        this.timed('synthesize', config, () => this.synthesizeNode.run(state, config)),
      )
      .addNode('remember', (state, config) =>
        this.timed('remember', config, () => this.rememberNode.run(state, config)),
      )
      // `recall` first, so a follow-up is made standalone before anything reads it.
      .addEdge(START, 'recall')
      .addEdge('recall', 'triage')
      // A simple question skips planning; triage has already seeded its retrieval.
      .addConditionalEdges(
        'triage',
        (state: AgentState) => (state.complexity === 'simple' ? 'execute' : 'plan'),
        { execute: 'execute', plan: 'plan' },
      )
      .addEdge('plan', 'execute')
      .addEdge('execute', 'reflect')
      .addConditionalEdges(
        'reflect',
        (state: AgentState) => (this.shouldLoop(state) ? 'execute' : 'synthesize'),
        { execute: 'execute', synthesize: 'synthesize' },
      )
      // After synthesis: extraction needs the answer, which has already streamed.
      .addEdge('synthesize', 'remember')
      .addEdge('remember', END);

    // The checkpointer makes `state.turns` outlive a run, which is why every other
    // channel must be cleared per turn (NEW_TURN_RESET).
    return builder.compile({ checkpointer: this.checkpointer });
  }

  // A thunk, not a wrapper: hoisting the arrow out of `addNode` loses its contextual
  // typing. A node that throws still closes its span, with the error recorded.
  private async timed<TResult>(
    name: string,
    config: LangGraphRunnableConfig,
    run: () => Promise<TResult>,
  ): Promise<TResult> {
    const endSpan = beginNodeSpan(config, name);
    try {
      const result = await run();
      endSpan();
      return result;
    } catch (error) {
      endSpan(error);
      throw error;
    }
  }

  // `reflect` already enforces the hop budget; re-checking keeps the guard on the edge that loops.
  private shouldLoop(state: AgentState): boolean {
    const hasPending = state.subQuestions.some((sq) => sq.status === 'pending');
    return hasPending && state.hops <= this.config.maxHops;
  }

  async run(options: AgentRunOptions): Promise<AgentRunResult> {
    const runId = randomUUID();
    const sessionId = options.sessionId ?? randomUUID();
    const started = Date.now();
    const startedAt = new Date(started).toISOString();

    const events: EmittedAgentEvent[] = [];
    const sink: AgentEventSink = (event) => {
      events.push(event);
      options.sink?.(event);
    };

    // The wall-clock budget and the caller hanging up collapse into one signal.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.agentTimeoutMs);
    const abortFromCaller = () => controller.abort();
    // A signal that has already fired never calls a listener added afterwards.
    if (options.signal?.aborted) controller.abort();
    options.signal?.addEventListener('abort', abortFromCaller, { once: true });

    const rootSpanId = randomUUID();
    const context: AgentRunContext = {
      runId,
      sessionId,
      sink,
      signal: controller.signal,
      counter: { seq: 0 },
      usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
      models: [],
      spans: [],
      rootSpanId,
      activeNodeSpanId: null,
    };

    const emit = (event: AgentEvent) =>
      sink({ ...event, seq: context.counter.seq++, ts: new Date().toISOString() });

    // The client needs the minted `sessionId` to ask a follow-up.
    emit({ type: 'run_started', runId, question: options.question, sessionId });

    try {
      const state = await this.graph.invoke(
        {
          question: options.question,
          askedQuestion: options.question,
          sessionId,
          runId,
          // The thread still holds the previous turn's channels; all but `turns` are cleared.
          ...NEW_TURN_RESET,
        },
        {
          configurable: {
            [AGENT_RUN_CONTEXT]: context,
            // One session is one LangGraph thread.
            thread_id: sessionId,
          },
        },
      );

      const answer = state.answer ?? {
        text: 'I could not find this in the available sources.',
        citations: [],
        abstained: true,
      };
      const latencyMs = Date.now() - started;

      emit({
        type: 'run_finished',
        answer,
        citations: answer.citations,
        usage: { inputTokens: context.usage.inputTokens, outputTokens: context.usage.outputTokens },
        costUsd: context.usage.costUsd,
        latencyMs,
        models: context.models,
      });

      this.logger.log(
        `Run ${runId} finished in ${latencyMs}ms — ${state.complexity}, ${state.evidence.length} evidence, ` +
          `${answer.citations.length} citations, turn ${state.turns.length} of session ${sessionId}`,
      );

      // After `run_finished`, and contained: a sweep that threw would reach the
      // `catch` below and record `run_failed` over an answer the client already has.
      const guardrails = await this.runGuardrails(runId, {
        question: options.question,
        answer,
        evidence: state.evidence,
      });

      await this.traces.record({
        runId,
        sessionId,
        question: options.question,
        startedAt,
        status: 'finished',
        answer,
        citations: answer.citations,
        events,
        usage: {
          inputTokens: context.usage.inputTokens,
          outputTokens: context.usage.outputTokens,
        },
        costUsd: context.usage.costUsd,
        latencyMs,
        models: context.models,
        error: null,
        spans: context.spans,
        rootSpanId,
      });

      return {
        runId,
        sessionId,
        question: options.question,
        answer,
        state,
        events,
        usage: {
          inputTokens: context.usage.inputTokens,
          outputTokens: context.usage.outputTokens,
        },
        costUsd: context.usage.costUsd,
        latencyMs,
        guardrails,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Run ${runId} failed: ${message}`);
      emit({ type: 'run_failed', error: message });

      await this.traces.record({
        runId,
        sessionId,
        question: options.question,
        startedAt,
        status: 'failed',
        answer: null,
        citations: [],
        events,
        usage: {
          inputTokens: context.usage.inputTokens,
          outputTokens: context.usage.outputTokens,
        },
        costUsd: context.usage.costUsd,
        latencyMs: Date.now() - started,
        models: context.models,
        error: message,
        spans: context.spans,
        rootSpanId,
      });

      throw error;
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', abortFromCaller);
      await this.pruneSessions();
    }
  }

  /** Must not throw; see the call site. */
  private async runGuardrails(runId: string, context: RunContext): Promise<GuardrailVerdict[]> {
    try {
      const verdicts = await this.guardrails.checkRun(context);
      this.guardrails.report(runId, verdicts);
      return verdicts;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Run ${runId}: the guardrail sweep failed and was skipped — ${message}`);
      return [];
    }
  }

  // After every run, failed ones included: they are the ones that leave half-finished
  // threads. A failure is logged, never thrown, because the answer is already sent.
  private async pruneSessions(): Promise<void> {
    try {
      const dropped = await this.checkpoints.pruneToRecentSessions(
        this.config.checkpointRetentionSessions,
      );
      if (dropped > 0) {
        this.logger.debug(`Pruned ${dropped} session(s) from the checkpoint store`);
      }
    } catch (error) {
      this.logger.warn(
        `Could not prune the checkpoint store: ${error instanceof Error ? error.message : error}`,
      );
    }
  }
}
