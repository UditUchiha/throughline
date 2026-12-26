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
    const sources = sourceFilter ?? [];
    // vec0 applies an `IN` on its key before ranking, so a sparse source still fills topK.
    const filter =
      sources.length > 0
        ? `AND chunk_id IN (SELECT id FROM chunks WHERE source IN (${sources.map(() => '?').join(',')}))`
        : '';
    return this.db
      .prepare<[string, number, ...string[]], VecRow>(
        `SELECT chunk_id, distance FROM vec_chunks
         WHERE embedding MATCH ? AND k = ? ${filter}
         ORDER BY distance`,
      )
      .all(JSON.stringify(queryEmbedding), topK, ...sources)
      .map((r) => ({ chunkId: r.chunk_id, distance: r.distance }));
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
