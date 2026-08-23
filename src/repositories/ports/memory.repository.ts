import type {
  MemoryCandidate,
  MemoryFact,
  MemoryFunnel,
  MemoryFunnelStage,
} from '../../memory/memory.types';

export interface MemorySearchHit {
  fact: MemoryFact;
  /** L2 distance; lower is more similar. */
  distance: number;
}

/**
 * Long-term memory facts and their funnel counters. Counters share this port
 * because they are written in the same transaction as the facts they count.
 */
export interface MemoryRepository {
  insert(candidate: MemoryCandidate, embedding: number[], origin: FactOrigin): Promise<MemoryFact>;

  /**
   * Nearest facts, closest first. Does not touch `lastUsedAt`: dedup searches too,
   * and counting that as use would stop decay from ever firing. Use {@link markUsed}.
   */
  search(embedding: number[], topK: number): Promise<MemorySearchHit[]>;

  /** The dedup merge: increments `accessCount` and refreshes `updatedAt`. */
  recordRestatement(factId: number): Promise<MemoryFact | null>;

  /** Stamps `lastUsedAt`, the clock decay is measured against. */
  markUsed(factIds: number[]): Promise<void>;

  all(): Promise<MemoryFact[]>;
  delete(factIds: number[]): Promise<void>;

  /** Facts whose `lastUsedAt` (or `createdAt`, if never used) is older than `before`. */
  findUnusedSince(before: string): Promise<MemoryFact[]>;

  countFacts(): Promise<number>;

  incrementFunnel(stage: MemoryFunnelStage, by?: number): Promise<void>;
  funnel(): Promise<MemoryFunnel>;
}

export interface FactOrigin {
  runId: string;
  sessionId: string;
}
