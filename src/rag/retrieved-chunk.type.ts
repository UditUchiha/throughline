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
  /**
   * Lower is more similar; not normalised to 0–1. Connectors must calibrate into
   * the same band, because `synthesize` ranks all evidence on this one field.
   */
  distance: number;
  source: CorpusSource | null;
  docId: string | null;
}
