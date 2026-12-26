import Database from 'better-sqlite3';
import * as sqliteVec from 'sqlite-vec';
import { runMigrations } from '../../database/migrations';
import { SqliteArticleRepository } from './sqlite-article.repository';
import { SqliteChunkRepository } from './sqlite-chunk.repository';
import { SqliteEmbeddingRepository } from './sqlite-embedding.repository';
import type { CorpusSource } from '../../common/types/knowledge.types';

const DIMS = 8;

// Pins the filtered search's completeness and ordering.
// Eight dimensions so hand-written vectors stay readable.
function db(): Database.Database {
  const database = new Database(':memory:');
  sqliteVec.load(database);
  runMigrations(database, DIMS);
  return database;
}

/** Distance from `vec(0)` grows with `offset`. */
function vec(offset: number): number[] {
  return Array.from({ length: DIMS }, (_, i) => (i === 0 ? 1 : i === 1 ? offset : 0));
}

describe('SqliteEmbeddingRepository.search', () => {
  let database: Database.Database;
  let embeddings: SqliteEmbeddingRepository;
  let chunks: SqliteChunkRepository;
  let articles: SqliteArticleRepository;

  beforeEach(() => {
    database = db();
    embeddings = new SqliteEmbeddingRepository(database);
    chunks = new SqliteChunkRepository(database);
    articles = new SqliteArticleRepository(database);
  });

  afterEach(() => database.close());

  /** One chunk per entry with vector `vec(i)`, so entry 0 is nearest to `vec(0)`. */
  async function seed(sources: (CorpusSource | null)[]): Promise<void> {
    const article = await articles.upsert({ title: 'a', path: 'a.md', checksum: 'x' });
    const rows = await chunks.insertMany(
      article.id,
      sources.map((source, i) => ({
        chunkIndex: i,
        text: `chunk ${i} (${source ?? 'none'})`,
        source,
        docId: `doc.${i}`,
      })),
    );
    await embeddings.insertMany(
      rows.map((row, i) => ({ chunkId: row.id, embedding: vec(i * 0.1) })),
    );
  }

  it('returns the nearest chunks, closest first, when unfiltered', async () => {
    await seed(['mail', 'chat', 'notes']);

    const hits = await embeddings.search(vec(0), 3);

    expect(hits).toHaveLength(3);
    expect(hits[0].distance).toBeLessThanOrEqual(hits[1].distance);
    expect(hits[1].distance).toBeLessThanOrEqual(hits[2].distance);
  });

  it('honours topK', async () => {
    await seed(['mail', 'mail', 'mail', 'mail']);

    expect(await embeddings.search(vec(0), 2)).toHaveLength(2);
  });

  it('returns only chunks of the requested source', async () => {
    await seed(['mail', 'chat', 'notes']);

    const hits = await embeddings.search(vec(0), 5, ['chat']);
    const ids = hits.map((h) => h.chunkId);
    const rows = await chunks.findByIds(ids);

    expect(rows.every((row) => row.source === 'chat')).toBe(true);
  });

  it('accepts several sources at once, as all_sources_search does not but chat+notes could', async () => {
    await seed(['mail', 'chat', 'notes', 'mail']);

    const hits = await embeddings.search(vec(0), 10, ['chat', 'notes']);
    const rows = await chunks.findByIds(hits.map((h) => h.chunkId));

    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.source).sort()).toEqual(['chat', 'notes']);
  });

  it('fills topK when the source is sparse among the nearest neighbours', async () => {
    // 20 chat chunks in front of 2 mail ones: a fixed over-fetch would return 0.
    await seed([...Array<CorpusSource>(20).fill('chat'), 'mail', 'mail']);

    const hits = await embeddings.search(vec(0), 2, ['mail']);
    const rows = await chunks.findByIds(hits.map((h) => h.chunkId));

    expect(hits).toHaveLength(2);
    expect(rows.every((row) => row.source === 'mail')).toBe(true);
  });

  it('finds a sparse source behind more vectors than one vec0 query may return', async () => {
    // vec0 refuses k > 4096, which the 3,000-document corpus already passes.
    await seed([...Array<CorpusSource>(4200).fill('chat'), 'mail']);

    expect(await embeddings.search(vec(0), 5, ['mail'])).toHaveLength(1);
  });

  it('returns everything available when the corpus holds fewer than topK of that source', async () => {
    await seed([...Array<CorpusSource>(10).fill('chat'), 'mail']);

    const hits = await embeddings.search(vec(0), 5, ['mail']);

    expect(hits).toHaveLength(1);
  });

  it('returns nothing for a source with no chunks at all, without scanning', async () => {
    await seed(['mail', 'mail']);

    expect(await embeddings.search(vec(0), 5, ['notes'])).toEqual([]);
  });

  it('treats an empty filter as unfiltered', async () => {
    await seed(['mail', 'chat']);

    expect(await embeddings.search(vec(0), 5, [])).toHaveLength(2);
  });

  it('never returns a chunk whose source is null under a filter', async () => {
    await seed([null, 'mail']);

    const hits = await embeddings.search(vec(0), 5, ['mail']);
    const rows = await chunks.findByIds(hits.map((h) => h.chunkId));

    expect(rows).toHaveLength(1);
    expect(rows[0].source).toBe('mail');
  });

  it('drops vectors when their chunks are deleted', async () => {
    await seed(['mail', 'chat']);
    const before = await embeddings.search(vec(0), 5);

    await embeddings.deleteByChunkIds([Number(before[0].chunkId)]);

    expect(await embeddings.search(vec(0), 5)).toHaveLength(1);
  });

  it('ignores an empty delete rather than clearing the table', async () => {
    await seed(['mail', 'chat']);

    await embeddings.deleteByChunkIds([]);

    expect(await embeddings.search(vec(0), 5)).toHaveLength(2);
  });
});
