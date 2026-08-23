import { Inject, Injectable } from '@nestjs/common';
import Database from 'better-sqlite3';
import { SQLITE_CONNECTION } from '../../database/database.constants';
import type { CorpusSource } from '../../common/types/knowledge.types';
import { EmbeddingRepository, EmbeddingSearchHit } from '../ports/embedding.repository';

interface VecRow {
  chunk_id: number;
  distance: number;
}

@Injectable()
export class SqliteEmbeddingRepository implements EmbeddingRepository {
  constructor(@Inject(SQLITE_CONNECTION) private readonly db: Database.Database) {}

  async insertMany(entries: { chunkId: number; embedding: number[] }[]): Promise<void> {
    const insert = this.db.prepare('INSERT INTO vec_chunks (chunk_id, embedding) VALUES (?, ?)');
    const insertAll = this.db.transaction((rows: typeof entries) => {
      for (const row of rows) {
        insert.run(BigInt(row.chunkId), JSON.stringify(row.embedding));
      }
    });
    insertAll(entries);
  }

  async deleteByChunkIds(chunkIds: number[]): Promise<void> {
    if (chunkIds.length === 0) return;
    const del = this.db.prepare('DELETE FROM vec_chunks WHERE chunk_id = ?');
    const deleteAll = this.db.transaction((ids: number[]) => {
      for (const id of ids) del.run(BigInt(id));
    });
    deleteAll(chunkIds);
  }

  async search(
    queryEmbedding: number[],
    topK: number,
    sourceFilter?: CorpusSource[],
  ): Promise<EmbeddingSearchHit[]> {
    if (!sourceFilter || sourceFilter.length === 0) {
      // Unfiltered: fast path, direct vec0 query.
      const rows = this.db
        .prepare<[string, number], VecRow>(
          `SELECT chunk_id, distance FROM vec_chunks
           WHERE embedding MATCH ? AND k = ?
           ORDER BY distance`,
        )
        .all(JSON.stringify(queryEmbedding), topK);
      return rows.map((r) => ({ chunkId: r.chunk_id, distance: r.distance }));
    }

    // vec0 cannot filter on non-vector columns, so over-fetch and post-filter.
    // A fixed window under-returns when the source is sparse among neighbours, so
    // widen until topK is met or the window covers every row in vec_chunks.
    const placeholders = sourceFilter.map(() => '?').join(',');
    const allowedIds = new Set(
      this.db
        .prepare<string[], { chunk_id: number }>(
          `SELECT id AS chunk_id FROM chunks WHERE source IN (${placeholders})`,
        )
        .all(...sourceFilter)
        .map((r) => r.chunk_id),
    );
    if (allowedIds.size === 0) return [];

    const totalVectors = this.db
      .prepare<[], { n: number }>(`SELECT COUNT(*) AS n FROM vec_chunks`)
      .get()!.n;

    const knn = this.db.prepare<[string, number], VecRow>(
      `SELECT chunk_id, distance FROM vec_chunks
       WHERE embedding MATCH ? AND k = ?
       ORDER BY distance`,
    );
    const queryJson = JSON.stringify(queryEmbedding);

    let k = Math.min(topK * 4, totalVectors);
    for (;;) {
      const matches = knn
        .all(queryJson, k)
        .filter((r) => allowedIds.has(r.chunk_id))
        .slice(0, topK);

      if (matches.length >= topK || k >= totalVectors) {
        return matches.map((r) => ({ chunkId: r.chunk_id, distance: r.distance }));
      }
      k = Math.min(k * 4, totalVectors);
    }
  }

  async neighbours(chunkId: number, topK: number): Promise<EmbeddingSearchHit[]> {
    if (topK <= 0) return [];

    const row = this.db
      .prepare<[bigint], { embedding: Buffer }>(
        'SELECT embedding FROM vec_chunks WHERE chunk_id = ?',
      )
      .get(BigInt(chunkId));
    if (!row) return [];

    // vec0 returns raw float32 bytes. Node pools small Buffers in a shared
    // ArrayBuffer, so `byteOffset` and a length in floats are both required.
    const vector = Array.from(
      new Float32Array(
        row.embedding.buffer,
        row.embedding.byteOffset,
        row.embedding.byteLength / Float32Array.BYTES_PER_ELEMENT,
      ),
    );

    // Over-fetch by one: a chunk is its own nearest neighbour and vec0 cannot exclude a rowid.
    return this.db
      .prepare<[string, number], VecRow>(
        `SELECT chunk_id, distance FROM vec_chunks
         WHERE embedding MATCH ? AND k = ?
         ORDER BY distance`,
      )
      .all(JSON.stringify(vector), topK + 1)
      .filter((r) => r.chunk_id !== chunkId)
      .slice(0, topK)
      .map((r) => ({ chunkId: r.chunk_id, distance: r.distance }));
  }
}
