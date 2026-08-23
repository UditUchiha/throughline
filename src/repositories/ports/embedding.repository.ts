import type { CorpusSource } from '../../common/types/knowledge.types';

export interface EmbeddingSearchHit {
  chunkId: number;
  distance: number;
}

export interface EmbeddingRepository {
  insertMany(entries: { chunkId: number; embedding: number[] }[]): Promise<void>;
  deleteByChunkIds(chunkIds: number[]): Promise<void>;
  /** Typed as `CorpusSource[]` because a misspelled source matches nothing rather than failing. */
  search(
    queryEmbedding: number[],
    topK: number,
    sourceFilter?: CorpusSource[],
  ): Promise<EmbeddingSearchHit[]>;

  /**
   * Nearest neighbours of an already indexed chunk, excluding itself. Reuses the
   * stored vector: re-embedding would cost a call per chunk and could land in a
   * different vector space if the model changed since indexing.
   * Returns `[]` when the chunk has no vector yet.
   */
  neighbours(chunkId: number, topK: number): Promise<EmbeddingSearchHit[]>;
}
