/**
 * Builds `database/app.db` from the corpus ahead of time, so the Docker image ships
 * a ready index. Free hosts have ephemeral disks and restart often; indexing at boot
 * would spend ~172 embedding calls per wake against a ~20-per-window free tier.
 *
 * Runs through ts-node, not from `dist/`: adding `scripts/` to `tsconfig.build.json`
 * moves the inferred `rootDir` and emits `dist/src/main.js`.
 *
 * Builds a fresh file unless `--resume` is passed, which keeps what an earlier run finished
 * (a large corpus outlasts one day of free embedding quota). A dev database also holds
 * traces and checkpoints, and an image built from it would ship them.
 *
 * Usage:
 *   pnpm corpus:index                                  # → $DATABASE_PATH
 *   DATABASE_PATH=./database/x.db pnpm corpus:index    # → somewhere else
 *
 * The target comes from the environment, not a flag: `@nestjs/config` snapshots
 * `process.env` when config.module.ts is imported, so setting it in `main()` would
 * index into the wrong database.
 *
 * Keyless with `EMBEDDING_PROVIDER=precomputed`, which is how the image builds it.
 */

import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { AppConfigService } from '../src/config/app-config.service';
import { DEFAULT_DATABASE_PATH } from '../src/config/env.schema';
import { IndexingService } from '../src/knowledge/indexing.service';
import { KnowledgeModule } from '../src/knowledge/knowledge.module';

async function main(): Promise<void> {
  // Read directly: the file must be gone before DatabaseModule opens it, which is
  // before AppConfigService can be asked. Reading is safe; assigning is not.
  const target = resolve(process.env.DATABASE_PATH ?? DEFAULT_DATABASE_PATH);
  if (!process.argv.includes('--resume')) removeExisting(target);

  const app = await NestFactory.createApplicationContext(KnowledgeModule, {
    logger: ['log', 'warn', 'error'],
  });

  try {
    const config = app.get(AppConfigService);
    const indexing = app.get(IndexingService);

    process.stdout.write(
      `Indexing ${config.knowledgePath} → ${target}\n` +
        `  provider ${config.embeddingProvider}\n\n`,
    );

    const started = Date.now();
    const summary = await indexing.reindexAll();
    const seconds = ((Date.now() - started) / 1000).toFixed(1);

    if (summary.indexed.length + summary.skipped.length === 0) {
      throw new Error(
        `Indexed nothing. "${config.knowledgePath}" has no documents, so the image would ` +
          `ship an empty index and every question would abstain.`,
      );
    }

    process.stdout.write(
      `\nIndexed ${summary.indexed.length} document(s), ` +
        `${summary.totalChunks} chunk(s) in ${seconds}s → ${target}\n`,
    );
  } finally {
    await app.close();
  }
}

/** Also removes `-wal`/`-shm`: sqlite would replay a leftover WAL into the new file. */
function removeExisting(target: string): void {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const path = `${target}${suffix}`;
    if (existsSync(path)) rmSync(path);
  }
}

main().catch((error: unknown) => {
  new Logger('corpus-index').error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
