import { Logger } from '@nestjs/common';
import Database from 'better-sqlite3';
import * as sqliteVec from 'sqlite-vec';
import { checkIndexIdentity } from './database.module';
import { runMigrations } from './migrations';
import { embeddingIdentity, embeddingModelId } from '../embeddings/embedding.types';

function db(): Database.Database {
  const database = new Database(':memory:');
  sqliteVec.load(database);
  runMigrations(database, 8);
  return database;
}

const IDENTITY = embeddingIdentity(embeddingModelId('gemini', 'gemini-embedding-001'), 768);

describe('checkIndexIdentity', () => {
  let database: Database.Database;
  const logger = new Logger('test');

  beforeEach(() => {
    database = db();
  });
  afterEach(() => database.close());

  function record(identity: string): void {
    database
      .prepare(`INSERT INTO index_meta (key, value) VALUES ('embedding_identity', ?)`)
      .run(identity);
  }

  it('passes on a fresh database, where no index exists to mismatch', () => {
    expect(() => checkIndexIdentity(database, IDENTITY, logger)).not.toThrow();
  });

  it('passes when the stored identity matches', () => {
    record(IDENTITY);

    expect(() => checkIndexIdentity(database, IDENTITY, logger)).not.toThrow();
  });

  it('passes for an identity built the way IndexingService builds it', () => {
    // Writer and checker must build the identity the same way.
    const written = embeddingIdentity(embeddingModelId('gemini', 'gemini-embedding-001'), 768);
    record(written);

    expect(() => checkIndexIdentity(database, IDENTITY, logger)).not.toThrow();
  });

  it('refuses when the model changed', () => {
    record(embeddingIdentity(embeddingModelId('ollama', 'bge-m3'), 768));

    expect(() => checkIndexIdentity(database, IDENTITY, logger)).toThrow(
      /Embedding model mismatch/,
    );
  });

  it('refuses when only the dimensions changed', () => {
    record(embeddingIdentity(embeddingModelId('gemini', 'gemini-embedding-001'), 1536));

    expect(() => checkIndexIdentity(database, IDENTITY, logger)).toThrow(
      /Embedding model mismatch/,
    );
  });

  it('refuses when the same model name is served by a different provider', () => {
    record(embeddingIdentity(embeddingModelId('ollama', 'gemini-embedding-001'), 768));

    expect(() => checkIndexIdentity(database, IDENTITY, logger)).toThrow(
      /Embedding model mismatch/,
    );
  });

  it('names both identities and what to do about it', () => {
    record(embeddingIdentity(embeddingModelId('ollama', 'bge-m3'), 1024));

    expect(() => checkIndexIdentity(database, IDENTITY, logger)).toThrow(
      /ollama\/bge-m3:1024[\s\S]*gemini\/gemini-embedding-001:768/,
    );
    expect(() => checkIndexIdentity(database, IDENTITY, logger)).toThrow(/reindex/);
  });

  it('accepts a precomputed build, which reports the replayed model not the provider', () => {
    // A precomputed build stamps the replayed model's identity; the real provider must accept it.
    record(IDENTITY);

    expect(() => checkIndexIdentity(database, IDENTITY, logger)).not.toThrow();
  });
});
