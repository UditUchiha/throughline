/**
 * PostToolUse hook: runs `corpus:generate --verify-only` after a corpus edit. A document
 * that drops its assigned fact corrupts the eval scores without failing any test.
 *
 * corpus-generate.ts exits 1 on an invalid ledger and 2 on a document that failed; the
 * report names those documents.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { repoRoot, readHookInput, editedPath } from './_hook-io.mjs';

const WATCHED = [
  'corpus/ledger/',
  'corpus/questions.yaml',
  'corpus/generated/', // hand-edited prose must still express its facts
];

const REPORT = resolve(repoRoot, 'corpus/.generation-report.json');

const input = await readHookInput();
const path = editedPath(input);

if (!path || !WATCHED.some((w) => path === w || path.startsWith(w))) {
  process.exit(0);
}

const run = spawnSync(
  process.execPath,
  [
    '--env-file-if-exists=.env',
    '-r',
    'ts-node/register',
    'scripts/corpus-generate.ts',
    '--verify-only',
  ],
  { cwd: repoRoot, encoding: 'utf-8', timeout: 120_000 },
);

// An unrunnable verifier (no node_modules yet) is a tooling gap, not a corpus defect.
if (run.error || run.status === null) {
  console.log(
    JSON.stringify({
      systemMessage: `Corpus verification could not run (${run.error?.message ?? 'timed out'}). Run \`pnpm corpus:generate --verify-only\` manually before committing.`,
    }),
  );
  process.exit(0);
}

// Ledger validation failed (e.g. a dangling fact id), so no report was written.
if (run.status !== 0 && run.status !== 2) {
  console.error(
    `Corpus ledger validation failed after editing ${path}:\n\n${run.stdout ?? ''}${run.stderr ?? ''}`,
  );
  process.exit(2);
}

if (!existsSync(REPORT)) process.exit(0);

const report = JSON.parse(readFileSync(REPORT, 'utf-8'));
if (!report.needingReview) process.exit(0);

const failures = report.entries
  .filter((e) => e.needsReview)
  .map((e) => {
    const missing = e.verification.filter((v) => !v.found).map((v) => v.token);
    return `  - ${e.docId} (${e.path}) is missing: ${missing.join(', ')}`;
  })
  .join('\n');

console.error(
  `Corpus verification failed after editing ${path} — ${report.needingReview} document(s) no ` +
    `longer express a fact assigned to them:\n\n${failures}\n\n` +
    `Each listed token is a literal string (an ISO date, an amount, a name) that the ledger ` +
    `says must appear in that document's retrievable text and does not.\n\n` +
    `Before assuming the document is at fault, check whether it could plausibly express the ` +
    `fact at all — a message cannot state something that had not happened when it was written. ` +
    `If it cannot, the fact needs splitting or reassigning in the ledger, not a regenerated ` +
    `document. fact.security-finding-2 was split into report and resolution for exactly this reason.`,
);
process.exit(2);
