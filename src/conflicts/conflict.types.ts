import type { CorpusSource } from '../common/types/knowledge.types';

export const CONFLICT_KINDS = ['superseded', 'unresolved'] as const;

export type ConflictKind = (typeof CONFLICT_KINDS)[number];

export function isConflictKind(value: unknown): value is ConflictKind {
  return typeof value === 'string' && (CONFLICT_KINDS as readonly string[]).includes(value);
}

export interface ScannedDocument {
  chunkId: number;
  docId: string;
  source: CorpusSource | null;
  text: string;
}

/**
 * Neighbours are chosen by rank, not distance: on this corpus a 0.40 cutoff admits 421
 * pairs and 0.50 admits 55% of all pairs, while the known supersessions rank 1st and 2nd.
 */
export interface ConflictCandidate {
  subject: ScannedDocument;
  neighbours: ScannedDocument[];
}

export interface ConflictSide {
  docId: string;
  source: CorpusSource | null;
  /** Quoted from the document, not paraphrased. */
  claim: string;
}

export interface Conflict {
  kind: ConflictKind;
  /** What the two documents disagree about, as a short noun phrase. */
  topic: string;
  /** For `superseded`, the claim no longer true. For `unresolved`, order carries no meaning. */
  outdated: ConflictSide;
  /** What replaced it, or the other irreconcilable claim. */
  current: ConflictSide;
  reasoning: string;
}

export interface ConflictReport {
  conflicts: Conflict[];
  documentsScanned: number;
  /** One model call per candidate, so this is also the cost. */
  documentsJudged: number;
  /** Candidates whose judgement threw; a report with failures is not a clean scan. */
  failures: number;
}
