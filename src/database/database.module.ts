import { Module, Logger } from '@nestjs/common';
import Database from 'better-sqlite3';
import * as sqliteVec from 'sqlite-vec';
import { mkdirSync } from 'fs';
import { dirname } from 'path';
import { AppConfigService } from '../config/app-config.service';
import { SQLITE_CONNECTION } from './database.constants';
import { runMigrations } from './migrations';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import {
  EMBEDDING_SERVICE,
  embeddingIdentity,
  type EmbeddingProvider,
} from '../embeddings/embedding.types';

/**
 * Fails boot when the index was built by a different embedding model or
 * dimensions: every stored vector would be meaningless for the current one.
 */
export function checkIndexIdentity(db: Database.Database, currentId: string, logger: Logger): void {
  const row = db
    .prepare<[], { value: string }>(`SELECT value FROM index_meta WHERE key = 'embedding_identity'`)
    .get();

  if (!row) {
    return;
  }

  if (row.value !== currentId) {
    throw new Error(
      `Embedding model mismatch: the index was built with "${row.value}", ` +
        `but the current config specifies "${currentId}". ` +
        `Delete ${db.name} and reindex, or change EMBEDDING_MODEL / EMBEDDING_DIMENSIONS to match.`,
    );
  }

  logger.debug(`Index identity check passed (${currentId})`);
}

@Module({
  imports: [EmbeddingsModule],
  providers: [
    {
      provide: SQLITE_CONNECTION,
      useFactory: (config: AppConfigService, embeddings: EmbeddingProvider): Database.Database => {
        const logger = new Logger('DatabaseModule');
        mkdirSync(dirname(config.databasePath), { recursive: true });

        const db = new Database(config.databasePath);
        db.pragma('journal_mode = WAL');
        db.pragma('foreign_keys = ON');
        sqliteVec.load(db);

        // Dimensions and identity come from the provider, not config: `precomputed`
        // reports the artifact's model, and IndexingService writes from the same object.
        runMigrations(db, embeddings.dimensions);
        checkIndexIdentity(
          db,
          embeddingIdentity(embeddings.modelId, embeddings.dimensions),
          logger,
        );

        return db;
      },
      inject: [AppConfigService, EMBEDDING_SERVICE],
    },
  ],
  exports: [SQLITE_CONNECTION],
})
export class DatabaseModule {}
