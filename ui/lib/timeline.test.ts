import { describe, expect, it } from 'vitest';
import type { RunSpan, StoredRun } from './api';
import { timelineRows } from './timeline';

const START = Date.parse('2026-12-26T08:00:00.000Z');
const run = { startedAt: new Date(START).toISOString(), latencyMs: 10_000 } as StoredRun;

function span(
  spanId: string,
  parentSpanId: string,
  kind: RunSpan['kind'],
  name: string,
  offsetMs: number,
  durationMs: number,
  extra: Partial<RunSpan> = {},
): RunSpan {
  const startedAt = new Date(START + offsetMs).toISOString();
  return {
    spanId,
    parentSpanId,
    kind,
    name,
    startedAt,
    durationMs,
    error: null,
    attributes: {},
    ...extra,
  };
}

describe('timelineRows', () => {
  it('shows each search on its own, names the model of other steps and drops bookkeeping', () => {
    const rows = timelineRows(run, [
      span('n4', 'root', 'node', 'synthesize', 4000, 6000),
      span('n1', 'root', 'node', 'recall', 0, 1),
      span('n2', 'root', 'node', 'triage', 0, 2000),
      span('l1', 'n2', 'llm', 'gemini/flash', 0, 2000),
      span('n3', 'root', 'node', 'execute', 2000, 1000),
      span('t1', 'n3', 'tool', 'mail_search', 2000, 800, {
        attributes: { query: 'who approved?' },
      }),
      span('t2', 'n3', 'tool', 'all_sources_search', 2000, 1000),
      span('l2', 'n4', 'llm', 'gemini/flash', 4000, 1000, { error: '429' }),
      span('l3', 'n4', 'llm', 'groq/gpt-oss', 5000, 5000),
    ]);

    expect(rows.map((row) => [row.label, row.detail])).toEqual([
      ['Judged the question', 'gemini/flash'],
      ['Searched email', 'who approved?'],
      ['Searched every source', null],
      ['Wrote the answer', '2 model calls, 1 failed: gemini/flash, groq/gpt-oss'],
    ]);
    expect(rows[1]).toMatchObject({ startPercent: 20, widthPercent: 8 });
    expect(rows[3]).toMatchObject({ startPercent: 40, widthPercent: 60 });
  });

  it('keeps a step that failed at once, and never draws past the end of the run', () => {
    const rows = timelineRows(run, [
      span('n1', 'root', 'node', 'triage', 0, 2, { error: 'No key' }),
      span('n2', 'root', 'node', 'synthesize', 9000, 3000),
    ]);

    expect(rows[0].error).toBe('No key');
    expect(rows[1].startPercent + rows[1].widthPercent).toBe(100);
  });
});
