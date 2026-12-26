import type { CorpusSource } from '../common/types/knowledge.types';

/**
 * Corpus chunks use their sqlite rowid; connector passages use a namespaced
 * string from {@link externalChunkId}, so the two id spaces can never collide
 * (a collision would make `mergeEvidence` drop one passage and mis-resolve a citation).
 */
export type ChunkId = number | string;

/** Readable rather than hashed so an evidence id can be looked up by hand. */
export function externalChunkId(namespace: string, ref: string): string {
  return `${namespace}:${ref}`;
}

export interface RetrievedChunk {
  chunkId: ChunkId;
  /** `null` for a connector passage, which has no indexed article. */
  articleId: number | null;
  articleTitle: string;
  text: string;
  /** L2: lower is more similar, not a 0–1 score. `null` from a connector, which measures none. */
  distance: number | null;
  source: CorpusSource | null;
  docId: string | null;
}
