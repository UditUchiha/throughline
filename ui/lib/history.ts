/**
 * Kept in this browser only: the site has no accounts, so a list held by the server
 * would show every visitor what the others asked.
 */
export interface PastRun {
  runId: string;
  question: string;
  askedAt: string;
}

const STORAGE_KEY = 'throughline.history';
const MAX_RUNS = 50;

export function readHistory(): PastRun[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter(isPastRun) : [];
  } catch {
    // Storage can be blocked, or hold something this build cannot read.
    return [];
  }
}

export function rememberRun(run: PastRun): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([run, ...readHistory()].slice(0, MAX_RUNS)));
  } catch {
    // Asking still works without a history.
  }
}

export function clearHistory(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Blocked storage has nothing to clear.
  }
}

function isPastRun(value: unknown): value is PastRun {
  if (typeof value !== 'object' || value === null) return false;
  const run = value as Partial<Record<keyof PastRun, unknown>>;
  return [run.runId, run.question, run.askedAt].every((field) => typeof field === 'string');
}
