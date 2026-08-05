// Each source is a subdirectory of the generated corpus. The single source of truth for
// CorpusSource; only src/config/env.schema.ts keeps a copy, to avoid domain imports.
export const CORPUS_SOURCES = ['mail', 'chat', 'notes'] as const;

export type CorpusSource = (typeof CORPUS_SOURCES)[number];

// For values from outside the type system: frontmatter, directory names, sqlite TEXT columns.
export function isCorpusSource(value: unknown): value is CorpusSource {
  return typeof value === 'string' && (CORPUS_SOURCES as readonly string[]).includes(value);
}

export interface Article {
  id: number;
  title: string;
  path: string;
  checksum: string;
  updatedAt: string;
}

export interface Chunk {
  id: number;
  articleId: number;
  chunkIndex: number;
  text: string;
  source: CorpusSource | null;
  /** Stable document id from frontmatter, used for citations. */
  docId: string | null;
}

export interface ChunkSearchResult extends Chunk {
  distance: number;
}

export interface IndexState {
  path: string;
  lastIndexed: string;
  checksum: string;
}
