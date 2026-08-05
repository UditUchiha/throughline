/**
 * PostToolUse hook: runs Prettier on edited TypeScript under the code directories. Never
 * the corpus: reflowing it would change the text the index and fact verifier read.
 * Calls Prettier's entrypoint, not the .bin shim, to avoid cmd/sh differences.
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { repoRoot, readHookInput, editedPath } from './_hook-io.mjs';

const FORMATTABLE = /^(src|test|scripts|evals)\/.*\.ts$/;
const PRETTIER = resolve(repoRoot, 'node_modules/prettier/bin/prettier.cjs');

const input = await readHookInput();
const path = editedPath(input);

if (!path || !FORMATTABLE.test(path) || !existsSync(PRETTIER)) {
  process.exit(0);
}

// Never a gate: a Prettier failure (e.g. a syntax error mid-edit) must not block the edit.
spawnSync(process.execPath, [PRETTIER, '--write', path], {
  cwd: repoRoot,
  encoding: 'utf-8',
  timeout: 30_000,
});

process.exit(0);
