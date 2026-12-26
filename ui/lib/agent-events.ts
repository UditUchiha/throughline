/**
 * Hand-kept mirror of the API's `src/agent/events.ts`; the UI deploys separately and cannot
 * import it.
 * Add new event variants here too. `lib/sse.ts` drops unknown events rather than crashing.
 */

export type Complexity = 'simple' | 'complex';
/**
 * The sources this build knows how to style. `CorpusSource` must stay open: the API
 * can add sources, and an unknown one renders under its raw name instead of crashing.
 */
export const KNOWN_SOURCES = ['mail', 'chat', 'notes'] as const;

export type KnownSource = (typeof KNOWN_SOURCES)[number];
export type CorpusSource = KnownSource | (string & {});
export type SubQuestionStatus = 'pending' | 'running' | 'done' | 'failed';

export interface SubQuestion {
  id: string;
  text: string;
  tool: string;
  status: SubQuestionStatus;
  /** 0 for the initial plan; incremented for each reflect-driven follow-up. */
  hop: number;
  error?: string;
}

export interface Evidence {
  evidenceId: string;
  docId: string | null;
  source: CorpusSource | null;
  title: string;
  text: string;
  /** Raw vector distance — **lower is more similar**. Not a 0–1 score. `null` from a connector. */
  distance: number | null;
  retrievedBy: string;
  tool: string;
}

/** Binds an `[n]` marker in the answer text to a specific piece of evidence. */
export interface Citation {
  marker: number;
  evidenceId: string;
}

/** One thing memory handed the run, or one thing the run committed to it. */
export interface MemoryRef {
  id: string;
  kind: string;
  text: string;
}

export interface AgentAnswer {
  text: string;
  citations: Citation[];
  abstained: boolean;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export type AgentEvent =
  | {
      type: 'run_started';
      runId: string;
      question: string;
      /** Send back with the next question to make it a follow-up. Absent on replays. */
      sessionId?: string;
    }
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
      /** Set only when the tool threw; an empty `evidenceIds` can be a legitimate miss. */
      error?: string;
    }
  | { type: 'evidence_added'; evidence: Evidence[] }
  | { type: 'reflect_done'; gapFound: boolean; followUps: SubQuestion[] }
  | { type: 'memory_read'; refs: MemoryRef[] }
  | { type: 'memory_written'; refs: MemoryRef[] }
  /** Emitted only if a follow-up was rewritten; later events describe `resolved`. */
  | { type: 'followup_resolved'; original: string; resolved: string }
  | { type: 'token_delta'; text: string }
  | {
      type: 'run_finished';
      answer: AgentAnswer;
      citations: Citation[];
      usage: TokenUsage;
      costUsd: number | null;
      latencyMs: number;
      /** Absent on older fixtures. */
      models?: string[];
    }
  | { type: 'run_failed'; error: string };

export type AgentEventType = AgentEvent['type'];

export type EmittedAgentEvent = AgentEvent & { seq: number; ts: string };
