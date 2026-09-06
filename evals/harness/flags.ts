/**
 * Flag parsing for `compare.ts`, `sweep.ts` and `judge-agreement.ts`: a flag
 * without `=` or with a malformed value is an error, never a fallback to the
 * default. `pnpm eval` has its own parser because it rejects unknown flags.
 */

/** `--mode single-shot` (no `=`) would otherwise fall back to the default unnoticed. */
function rawValue(argv: string[], flag: string): string | null {
  if (argv.includes(flag)) {
    throw new Error(`${flag} needs a value, written as ${flag}=<value>`);
  }
  const found = argv.find((arg) => arg.startsWith(`${flag}=`));
  return found ? found.slice(flag.length + 1) : null;
}

export function flagValue(argv: string[], flag: string, fallback: string): string {
  const value = rawValue(argv, flag);
  if (value === null) return fallback;
  if (value === '') throw new Error(`${flag} was given an empty value`);
  return value;
}

export function flagInt(argv: string[], flag: string, fallback: number): number {
  const value = rawValue(argv, flag);
  if (value === null) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${flag} must be a non-negative integer, got "${value}"`);
  }
  return parsed;
}

/** Validates instead of casting, so a typo fails here rather than downstream. */
export function flagChoice<T extends string>(
  argv: string[],
  flag: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const value = rawValue(argv, flag);
  if (value === null) return fallback;
  const match = allowed.find((option) => option === value);
  if (match === undefined) {
    throw new Error(`${flag} must be one of ${allowed.join(', ')}, got "${value}"`);
  }
  return match;
}
