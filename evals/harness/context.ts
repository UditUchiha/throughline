import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { AppConfigService } from '../../src/config/app-config.service';
import { DEFAULT_DATABASE_PATH } from '../../src/config/env.schema';
import { IndexingService } from '../../src/knowledge/indexing.service';
import { ToolRegistry } from '../../src/agent/tools/tool-registry';
import { GuardrailService } from '../../src/guardrails/guardrail.service';
import type { EvalOptions } from './cli';

/**
 * Boots the real application (not mocks, so the suite scores the wiring that
 * ships) against an isolated database, and reindexes first so a stale index is
 * reported rather than measured.
 */

export interface EvalContext {
  app: INestApplicationContext;
  config: AppConfigService;
  toolNames: string[];
  guardrailNames: string[];
  reindexed: boolean;
}

/**
 * `@nestjs/config` snapshots `process.env` when `src/config/config.module.ts` is
 * *imported*, not when Nest boots. Everything here must run before that import,
 * which is why `AppModule` is loaded with a deferred `require` below and
 * `verifyEnvironment` checks the settings landed.
 */
function applyEnvironment(options: EvalOptions): void {
  process.env.DATABASE_PATH = options.database;

  // Connectors off by default: `DEMO_MODE` defaults to on, and its vault is not
  // in the answer key, so a correct answer from it would score as unsupported.
  process.env.DEMO_MODE = options.connectors ? 'true' : 'false';
  if (!options.connectors) process.env.MCP_SERVERS = '[]';

  // Off, as on the public deployment: a fact kept from one question could answer the next.
  process.env.LONG_TERM_MEMORY = 'false';

  if (!options.trace) process.env.LANGSMITH_TRACING = 'false';
}

/**
 * A results file's `connectors: false` is a claim about the run, so it is read
 * back off the booted application rather than echoed from the flag. Throws
 * rather than warns: measuring the wrong configuration wastes every model call.
 */
function verifyEnvironment(config: AppConfigService, options: EvalOptions): void {
  const mismatches: string[] = [];

  if (resolve(config.databasePath) !== resolve(options.database)) {
    mismatches.push(`DATABASE_PATH is "${config.databasePath}", expected "${options.database}"`);
  }
  if (config.demoMode !== options.connectors) {
    mismatches.push(`DEMO_MODE is ${config.demoMode}, expected ${options.connectors}`);
  }
  if (!options.connectors && config.mcpServers.length > 0) {
    mismatches.push(`${config.mcpServers.length} MCP server(s) configured with connectors off`);
  }
  if (config.longTermMemory) mismatches.push('LONG_TERM_MEMORY is on, expected off');

  if (mismatches.length > 0) {
    const detail = mismatches.map((line) => `  - ${line}`).join('\n');
    throw new Error(
      `The eval environment did not take effect:\n${detail}\n\n` +
        `Something imported src/config/config.module.ts before applyEnvironment() ran — ` +
        `@nestjs/config snapshots process.env inside its @Module decorator, so an import ` +
        `is enough. Load it with a dynamic import() after the environment is set.`,
    );
  }
}

/**
 * Eval runs write traces and checkpoints; a copy keeps them out of
 * the developer's database without re-embedding the corpus. `.backup()` rather
 * than a file copy because WAL mode can leave committed pages in `-wal`.
 */
async function isolateDatabase(source: string, destination: string): Promise<'copied' | 'empty'> {
  mkdirSync(dirname(destination), { recursive: true });

  // A leftover copy could carry rows the checksum-based reindex never revisits.
  for (const suffix of ['', '-wal', '-shm']) {
    rmSync(`${destination}${suffix}`, { force: true });
  }

  if (!existsSync(source)) return 'empty';

  const db = new Database(source, { readonly: true });
  try {
    await db.backup(destination);
  } finally {
    db.close();
  }
  return 'copied';
}

export async function createEvalContext(options: EvalOptions): Promise<EvalContext> {
  // The harness's one `process.env` read (exempted in check-conventions.mjs): the
  // source database must be known before the Nest context that owns config exists.
  const liveDatabase = process.env.DATABASE_PATH ?? DEFAULT_DATABASE_PATH;

  if (liveDatabase !== options.database) {
    const outcome = await isolateDatabase(liveDatabase, options.database);
    if (outcome === 'empty') {
      console.warn(
        `No database at ${liveDatabase} — the suite will index the corpus from scratch, ` +
          `which costs one embedding batch per document.`,
      );
    }
  }

  applyEnvironment(options);

  // Deferred so config.module.ts is evaluated after applyEnvironment. Not
  // `await import()`: under `module: nodenext` that emits a real ESM import, and
  // Node rejects the extensionless specifier at runtime.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { AppModule } = require('../../src/app.module') as typeof import('../../src/app.module');

  const app = await NestFactory.createApplicationContext(AppModule, {
    // Warnings stay: a failover or a skipped MCP server changes what the numbers mean.
    logger: ['warn', 'error'],
    bufferLogs: false,
  });
  app.enableShutdownHooks();

  verifyEnvironment(app.get(AppConfigService), options);

  const summary = await app.get(IndexingService).reindexAll();
  if (summary.indexed.length > 0) {
    console.warn(
      `Index was stale: ${summary.indexed.length} document(s) re-indexed, ` +
        `${summary.skipped.length} unchanged, ${summary.removed.length} removed.`,
    );
  }

  return {
    app,
    config: app.get(AppConfigService),
    toolNames: app.get(ToolRegistry).names(),
    guardrailNames: app.get(GuardrailService).names(),
    reindexed: summary.indexed.length > 0,
  };
}
