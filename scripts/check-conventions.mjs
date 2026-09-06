/**
 * The conventions gate: `pnpm check:conventions`.
 *
 * Enforces the rules CLAUDE.md states in prose, and exits non-zero naming the file
 * and line of each violation.
 *
 * - `process.env` rule: about reads, not occurrences. LangSmith tracing writes
 *   `LANGSMITH_*` back into the environment for libraries to read; writes pass.
 * - `evals/` is checked for `process.env` and singletons but not `console`: it is a
 *   CLI, and stdout is its logger.
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = join(ROOT, 'src');
const EVALS = join(ROOT, 'evals');

/** Files allowed to read `process.env` outside `src/config/`, each with its reason. */
const PROCESS_ENV_EXEMPTIONS = new Map([
  [
    'src/logger/logger.module.ts',
    'reads NODE_ENV to pick a Pino transport. Long-standing, and the logger is ' +
      'constructed before AppConfigService exists.',
  ],
  [
    'src/integrations/mcp/mcp-host.service.ts',
    'passes the ambient environment to an stdio child process. It reads the whole ' +
      'environment as a value to forward, not a setting to act on.',
  ],
  [
    'evals/harness/context.ts',
    'reads DATABASE_PATH to decide which database to copy the eval index from. ' +
      'It runs before NestFactory, so AppConfigService does not exist yet — that ' +
      'is the point of the read rather than a way around it. The default it falls ' +
      'back to is imported from env.schema.ts, not written out again.',
  ],
]);

function stripNonCode(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '))
    .replace(
      /(^|[^:])\/\/[^\n]*/g,
      (match, prefix) => prefix + ' '.repeat(match.length - prefix.length),
    )
    .replace(/`(?:\\.|[^`\\])*`/g, (match) => match.replace(/[^\n]/g, ' '))
    .replace(/'(?:\\.|[^'\\\n])*'/g, (match) => ' '.repeat(match.length))
    .replace(/"(?:\\.|[^"\\\n])*"/g, (match) => ' '.repeat(match.length));
}

function walk(dir) {
  const found = [];
  if (!existsSync(dir)) return found;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(full));
    else if (entry.isFile() && extname(entry.name) === '.ts') found.push(full);
  }
  return found;
}

function relativePath(full) {
  return relative(ROOT, full).split('\\').join('/');
}

const violations = [];

function violate(rule, file, line, detail) {
  violations.push({ rule, file, line, detail });
}

// --- Rule 1: no process.env READS outside src/config/ (src/ AND evals/) -------

const PROCESS_ENV = /process\.env(?:\.(\w+)|\[[^\]]+\])?/g;

for (const full of [...walk(SRC), ...walk(EVALS)]) {
  const file = relativePath(full);
  if (file.startsWith('src/config/')) continue;

  const code = stripNonCode(readFileSync(full, 'utf8'));
  const lines = code.split('\n');

  lines.forEach((text, index) => {
    for (const match of text.matchAll(PROCESS_ENV)) {
      const after = text.slice(match.index + match[0].length);
      // A write is `process.env.X = value`. Everything else — a read, a spread, a
      // comparison — is what the rule is about. `==`, `===` and `=>` are reads.
      const isWrite = /^\s*=(?![=>])/.test(after);
      if (isWrite) continue;
      if (PROCESS_ENV_EXEMPTIONS.has(file)) continue;

      violate(
        'process.env read outside src/config/',
        file,
        index + 1,
        `${match[0]} — add the variable to src/config/env.schema.ts and read it through AppConfigService`,
      );
    }
  });
}

for (const [file] of PROCESS_ENV_EXEMPTIONS) {
  // An exemption for a file that no longer exists is a rule quietly getting
  // weaker, so it is an error rather than something to ignore.
  try {
    statSync(join(ROOT, file));
  } catch {
    violate('stale exemption', 'scripts/check-conventions.mjs', 0, `${file} no longer exists`);
  }
}

// --- Rule 2: no console.* in src/ (use the Nest Logger) -----------------------

for (const full of walk(SRC)) {
  const file = relativePath(full);
  // Specs print nothing, but a spec asserting on console output is legitimate.
  if (file.endsWith('.spec.ts')) continue;

  const code = stripNonCode(readFileSync(full, 'utf8'));
  code.split('\n').forEach((text, index) => {
    const match = /\bconsole\.(log|info|warn|error|debug|trace)\b/.exec(text);
    if (match) {
      violate('console.* in src/', file, index + 1, `${match[0]} — use the NestJS Logger`);
    }
  });
}

// --- Rule 3: no module-level singletons (src/ AND evals/) ---------------------

for (const full of [...walk(SRC), ...walk(EVALS)]) {
  const file = relativePath(full);
  if (file.endsWith('.spec.ts')) continue;

  const code = stripNonCode(readFileSync(full, 'utf8'));
  code.split('\n').forEach((text, index) => {
    if (/^export\s+const\s+\w+\s*(?::[^=]+)?=\s*new\s+[A-Z]/.test(text)) {
      violate(
        'module-level singleton',
        file,
        index + 1,
        'make it @Injectable() and wire it through Nest DI',
      );
    }
  });
}

// --- Report -------------------------------------------------------------------

if (violations.length === 0) {
  console.log(
    'conventions: ok — process.env reads and console.* in src/, singletons in src/ and evals/',
  );
  process.exit(0);
}

console.error(`\nconventions: ${violations.length} violation(s)\n`);
for (const violation of violations) {
  console.error(`  ${violation.file}:${violation.line}`);
  console.error(`    [${violation.rule}] ${violation.detail}\n`);
}
console.error(
  'If a violation is genuinely correct, add it to the exemption list in\n' +
    'scripts/check-conventions.mjs with a sentence saying why.\n',
);
process.exit(1);
