// Closed because it is offered to the extraction model as an enum.
export const MEMORY_KINDS = ['preference', 'relationship', 'correction'] as const;

export type MemoryKind = (typeof MEMORY_KINDS)[number];

export interface MemoryFact {
  id: number;
  text: string;
  kind: MemoryKind;
  importance: number;
  /** Times this fact has been stated. Incremented on merge, never on read. */
  accessCount: number;
  createdAt: string;
  updatedAt: string;
  /** Last time the fact was recalled into a run; searches for dedup do not count. */
  lastUsedAt: string | null;
  sourceRunId: string;
  sourceSessionId: string;
}

/** A fact the extractor proposed, before scoring or deduplication. */
export interface MemoryCandidate {
  text: string;
  kind: MemoryKind;
  importance: number;
}

/**
 * Cumulative retention funnel counts. Each proposed candidate lands in exactly one outcome,
 * so `proposed - droppedLowImportance - mergedDuplicate - stored` is always 0.
 */
export interface MemoryFunnel {
  /**
   * Runs skipped by the `mentionsSelf` gate before extraction. Outside the funnel
   * arithmetic: a skipped run proposes nothing. Keeps a `proposed: 0` distinguishable
   * from "the gate skipped everything".
   */
  skippedNoSelfReference: number;
  proposed: number;
  droppedLowImportance: number;
  mergedDuplicate: number;
  stored: number;
}

export type MemoryFunnelStage = keyof MemoryFunnel;

export const MEMORY_FUNNEL_STAGES: MemoryFunnelStage[] = [
  'skippedNoSelfReference',
  'proposed',
  'droppedLowImportance',
  'mergedDuplicate',
  'stored',
];

// Stored, not merged: counting merges would let one fact re-merged forever report 100%.
export function retentionRate(funnel: MemoryFunnel): number | null {
  if (funnel.proposed === 0) return null;
  return funnel.stored / funnel.proposed;
}
