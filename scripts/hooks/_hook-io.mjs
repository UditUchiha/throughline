/**
 * Shared helpers for the Claude Code hooks in this directory. Exit codes:
 *   0  = carry on (stdout is not shown to the model)
 *   2  = blocking error; stderr is fed back to the model
 *   1  = the hook itself broke; shown to the user, does not block
 *
 * Plain .mjs using only the standard library: they run on every matching tool call,
 * and must work before `pnpm install`.
 */

import { fileURLToPath } from 'node:url';
import { dirname, resolve, relative, sep } from 'node:path';

/** Derived from this file's location, so the caller's cwd does not matter. */
export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Reads the hook payload from stdin. Returns `{}` if stdin is empty or not JSON. */
export async function readHookInput() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

/**
 * Repo-relative POSIX path of the file a tool call touched, or null. PreToolUse only has
 * `tool_input`; PostToolUse may report the path on the response.
 */
export function editedPath(input) {
  const raw = input?.tool_input?.file_path ?? input?.tool_response?.filePath;
  if (typeof raw !== 'string' || raw.length === 0) return null;

  const rel = relative(repoRoot, resolve(repoRoot, raw));
  if (rel.startsWith('..')) return null;
  return rel.split(sep).join('/');
}
