import type { CorpusSource } from '../common/types/knowledge.types';

/** Triage verdict. `simple` questions skip planning and get a single retrieval. */
export type Complexity = 'simple' | 'complex';

export type SubQuestionStatus = 'pending' | 'running' | 'done' | 'failed';

export interface SubQuestion {
  id: string;
  text: string;
  tool: string;
  status: SubQuestionStatus;
  /** Absent = independent. */
  dependsOn?: string[];
  /** 0 for the initial plan; incremented for each reflect-driven follow-up. */
  hop: number;
  error?: string;
}

/**
 * A retrieved chunk in agent state. `evidenceId` never changes once minted,
 * which keeps citation validity a deterministic check.
 */
export interface Evidence {
  evidenceId: string;
  docId: string | null;
  source: CorpusSource | null;
  title: string;
  text: string;
  /** Raw sqlite-vec distance: lower is more similar, and not a 0–1 score. */
  distance: number;
  /** Id of the sub-question whose tool call produced this. */
  retrievedBy: string;
  tool: string;
}

/**
 * Binds an `[n]` marker in the answer text to a specific piece of evidence.
 * `marker` is 1-based and matches the numbering shown to the model.
 */
export interface Citation {
  marker: number;
  evidenceId: string;
}

/**
 * One thing memory handed a run, or one thing the run committed to it. `kind`
 * is free-form so new memory kinds need no new variants in the event contract.
 */
export interface MemoryRef {
  id: string;
  kind: string;
  text: string;
}

/**
 * One completed exchange in a session. `question` is what was typed (what
 * extraction mines); `standalone` is the self-contained rewrite, which is what
 * makes the next follow-up resolvable.
 */
export interface SessionTurn {
  question: string;
  /** Absent when the question needed no resolving. */
  standalone?: string;
  answer: string;
  abstained: boolean;
  at: string;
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
