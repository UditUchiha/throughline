import { Chunk, CorpusSource } from '../../common/types/knowledge.types';

export interface NewChunk {
  chunkIndex: number;
  text: string;
  source: CorpusSource | null;
  docId: string | null;
}

export interface SourceCount {
  source: CorpusSource;
  documents: number;
}

export interface ChunkRepository {
  insertMany(articleId: number, chunks: NewChunk[]): Promise<Chunk[]>;
  /** Unbounded: only the conflict scanner calls it, and it needs the whole corpus. */
  findAll(): Promise<Chunk[]>;
  /** Documents, not chunks: one long document can be several chunks. */
  countDocumentsBySource(): Promise<SourceCount[]>;
  findById(id: number): Promise<Chunk | null>;
  findByIds(ids: number[]): Promise<Chunk[]>;
  findByArticleId(articleId: number): Promise<Chunk[]>;
  deleteByArticleId(articleId: number): Promise<void>;
}
