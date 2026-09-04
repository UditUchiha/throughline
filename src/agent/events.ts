import type {
  AgentAnswer,
  Citation,
  Complexity,
  Evidence,
  MemoryRef,
  SubQuestion,
  TokenUsage,
} from './agent.types';

/**
 * The agent event contract, forwarded verbatim over SSE and mirrored in
 * `ui/lib/agent-events.ts`. Append-only: changing or removing a member breaks
 * the UI and the recorded fixtures.
 */
export type AgentEvent =
  | {
      type: 'run_started';
      runId: string;
      question: string;
      /**
       * Minted by the server when the caller sends none; the client sends it back
       * to ask a follow-up. Absent on replays and older fixtures.
       */
      sessionId?: string;
    }
  /** Always the first event of a replayed run, so a recording cannot pass as live. */
  | {
      type: 'run_replayed';
      slug: string;
      question: string;
      capturedAt: string;
      reason: 'requested' | 'quota_exhausted';
    }
  | { type: 'triage_done'; complexity: Complexity; reasoning: string }
  | { type: 'plan_created'; subQuestions: SubQuestion[] }
  | { type: 'tool_started'; subQuestionId: string; tool: string; input: string }
  | {
      type: 'tool_finished';
      subQuestionId: string;
      tool: string;
      evidenceIds: string[];
      latencyMs: number;
      /** Set only when the tool threw; an empty `evidenceIds` alone may be a legitimate miss. */
      error?: string;
    }
  | { type: 'evidence_added'; evidence: Evidence[] }
  | { type: 'reflect_done'; gapFound: boolean; followUps: SubQuestion[] }
  | { type: 'memory_read'; refs: MemoryRef[] }
  | { type: 'memory_written'; refs: MemoryRef[] }
  /** Emitted only when `recall` changed the text; later events describe `resolved`. */
  | { type: 'followup_resolved'; original: string; resolved: string }
  | { type: 'token_delta'; text: string }
  | {
      type: 'run_finished';
      answer: AgentAnswer;
      citations: Citation[];
      usage: TokenUsage;
      costUsd: number | null;
      latencyMs: number;
      /** `provider/model` for every model used, in first-use order. Absent in older fixtures. */
      models?: string[];
    }
  | { type: 'run_failed'; error: string };

export type AgentEventType = AgentEvent['type'];

/** `seq` and `ts` are stamped by the emitter, so no node sets them. */
export type EmittedAgentEvent = AgentEvent & { seq: number; ts: string };

/** Sink handed to the graph by whoever started the run (SSE writer, test spy). */
export type AgentEventSink = (event: EmittedAgentEvent) => void;
