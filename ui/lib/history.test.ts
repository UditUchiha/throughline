import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearHistory, readHistory, rememberRun } from './history';

const run = (n: number) => ({
  runId: `run-${n}`,
  question: `Question ${n}?`,
  askedAt: '2026-12-26',
});

describe('history', () => {
  let stored: string | null;

  beforeEach(() => {
    stored = null;
    vi.stubGlobal('localStorage', {
      getItem: () => stored,
      setItem: (_key: string, value: string) => (stored = value),
      removeItem: () => (stored = null),
    });
  });

  it('lists the newest question first and keeps the last fifty', () => {
    for (let n = 1; n <= 60; n++) rememberRun(run(n));

    expect(readHistory()).toHaveLength(50);
    expect(readHistory()[0]).toEqual(run(60));
    clearHistory();
    expect(readHistory()).toEqual([]);
  });

  it('ignores stored data it cannot read', () => {
    stored = JSON.stringify([run(1), { runId: 7 }, null]);
    expect(readHistory()).toEqual([run(1)]);
    stored = 'not json';
    expect(readHistory()).toEqual([]);
  });

  it('never breaks asking when the browser blocks storage', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
    });
    expect(() => rememberRun(run(1))).not.toThrow();
    expect(readHistory()).toEqual([]);
  });
});
