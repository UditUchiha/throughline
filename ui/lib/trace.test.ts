import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeRun, makeSpan } from './trace.fixture';
import {
  axisMarks,
  compareRuns,
  oneOf,
  selectRuns,
  SHOWS,
  traceRows,
  type TraceRun,
} from './trace';

const everything = { show: 'all', sort: 'newest', text: '' } as const;
const ids = (runs: TraceRun[]) => runs.map((run) => run.runId);

describe('traceRows', () => {
  it('puts searches and model calls under the step they ran in, in order', () => {
    const { rows, hidden } = traceRows(
      makeRun({
        spans: [
          makeSpan('execute', 'node', 'execute', 2000, 1000),
          makeSpan('notes', 'tool', 'notes_search', 2100, 800, { parentSpanId: 'execute' }),
          makeSpan('mail', 'tool', 'mail_search', 2000, 700, {
            parentSpanId: 'execute',
            attributes: { query: 'who approved it', evidenceCount: 0 },
          }),
          makeSpan('recall', 'node', 'recall', 0, 1),
          makeSpan('triage', 'node', 'triage', 1, 1999),
          makeSpan('model', 'llm', 'groq/openai/gpt-oss-20b', 1, 1998, {
            parentSpanId: 'triage',
            attributes: { provider: 'groq', inputTokens: 1420, outputTokens: 45, costUsd: 0.0002 },
          }),
        ],
      }),
    );

    expect(rows.map(({ depth, label, line, startMs }) => [depth, label, line, startMs])).toEqual([
      [0, 'Judged the question', 'all', 1],
      [1, 'gpt-oss-20b', 'all', 1],
      [0, 'Searched', 'all', 2000],
      [1, 'Searched email', 'mail', 2000],
      [1, 'Searched notes', 'notes', 2100],
    ]);
    expect(hidden).toBe(1);
    expect(rows[1].facts).toEqual([
      ['Provider', 'groq'],
      ['Tokens in', '1,420'],
      ['Tokens out', '45'],
      ['Cost', '$0.0002'],
    ]);
    // Finding nothing is an answer, not a missing number.
    expect(rows[3]).toMatchObject({
      query: 'who approved it',
      facts: [['Passages found', '0']],
    });
  });

  it('never drops a step that failed, or a call made outside any step', () => {
    const { rows } = traceRows(
      makeRun({
        spans: [
          makeSpan('triage', 'node', 'triage', 0, 2, { error: 'No key' }),
          makeSpan('model', 'llm', 'gemini/flash', 5, 900, { parentSpanId: 'the-run-itself' }),
        ],
      }),
    );
    expect(rows.map((row) => [row.label, row.error])).toEqual([
      ['Judged the question', 'No key'],
      ['flash', null],
    ]);
  });
});

describe('selectRuns', () => {
  const runs = [
    makeRun({ runId: 'old', question: 'Who owns billing?', startedAt: '2026-09-05T10:00:00.000Z' }),
    makeRun({
      runId: 'slow',
      question: 'Who owns billing?',
      startedAt: '2026-12-01T10:00:00.000Z',
      latencyMs: 30_000,
      spans: [makeSpan('s', 'node', 'synthesize', 0, 10_001)],
    }),
    makeRun({
      runId: 'failed-step',
      question: 'When did Helios launch?',
      startedAt: '2026-11-01T10:00:00.000Z',
      costUsd: null,
      // A failed search does not have to fail the run.
      spans: [makeSpan('t', 'tool', 'mail_search', 0, 10_001, { error: 'Timed out' })],
    }),
  ];

  it('orders by date, time or cost, and counts an unknown cost as the lowest', () => {
    expect(ids(selectRuns(runs, everything))).toEqual(['slow', 'failed-step', 'old']);
    expect(ids(selectRuns(runs, { ...everything, sort: 'slowest' }))[0]).toBe('slow');
    expect(ids(selectRuns(runs, { ...everything, sort: 'dearest' })).at(-1)).toBe('failed-step');
  });

  it('filters by failure, slow step, repeats and words in any order', () => {
    expect(ids(selectRuns(runs, { ...everything, show: 'failed' }))).toEqual(['failed-step']);
    expect(ids(selectRuns(runs, { ...everything, show: 'slow' }))).toEqual(['slow']);
    expect(ids(selectRuns(runs, { ...everything, show: 'repeated' }))).toEqual(['slow', 'old']);
    expect(ids(selectRuns(runs, { ...everything, text: ' LAUNCH helios ' }))).toEqual([
      'failed-step',
    ]);
  });

  it('falls back to the first choice for an address it does not know', () => {
    expect(oneOf(SHOWS, 'slow')).toBe('slow');
    expect(oneOf(SHOWS, '<script>')).toBe('all');
    expect(oneOf(SHOWS, null)).toBe('all');
  });
});

describe('compareRuns', () => {
  it('says what the second run used against the first, and adds up repeated steps', () => {
    const { totals, steps } = compareRuns(
      makeRun({
        latencyMs: 9_000,
        costUsd: 0.004,
        spans: [
          makeSpan('c1', 'node', 'reflect', 0, 1000),
          makeSpan('c2', 'node', 'reflect', 0, 500),
          makeSpan('m', 'llm', 'gemini/flash', 0, 700),
          // Overlaps the call before it by 500 ms.
          makeSpan('m2', 'llm', 'gemini/flash', 200, 900),
          makeSpan('m3', 'llm', 'gemini/flash', 300, 100),
          makeSpan('t', 'tool', 'mail_search', 0, 300),
        ],
      }),
      makeRun({
        latencyMs: 4_000,
        costUsd: null,
        spans: [
          makeSpan('w', 'node', 'synthesize', 0, 2000),
          makeSpan('r', 'node', 'recall', 0, 1),
        ],
      }),
    );
    expect(totals.find((row) => row.name === 'Time')).toEqual({
      name: 'Time',
      a: '9.0 s',
      b: '4.0 s',
      change: '5.0 s less',
    });
    expect(totals.find((row) => row.name === 'Searches')).toMatchObject({ change: '1 fewer' });
    expect(totals.find((row) => row.name === 'Of that, in model calls')).toMatchObject({
      a: '1.1 s',
      b: '0.00 s',
    });
    expect(totals.find((row) => row.name === 'Cost')).toMatchObject({ b: 'Unknown', change: null });
    expect(steps).toEqual([
      { name: 'Checked for gaps', a: '1.5 s', b: '0.00 s', change: '1.5 s less' },
      { name: 'Wrote the answer', a: '0.00 s', b: '2.0 s', change: '2.0 s more' },
    ]);
  });
});

describe('axisMarks', () => {
  it.each([
    [2_471, [0, 1000, 2000]],
    [18_000, [0, 5000, 10_000, 15_000]],
    [307_847, [0, 100_000, 200_000, 300_000]],
    [0, [0]],
  ])('marks %i ms in round numbers', (total, marks) => {
    expect(axisMarks(total)).toEqual(marks);
  });
});

describe('the saved runs that ship with the site', () => {
  const file = readFileSync(join(__dirname, '..', 'public', 'runs.json'), 'utf8');
  const runs = JSON.parse(file) as TraceRun[];

  it('hold only questions from the public test set, never one a person typed', () => {
    const corpus = readFileSync(join(__dirname, '..', '..', 'corpus', 'questions.yaml'), 'utf8');
    const asked = new Set(runs.map((run) => run.question));
    for (const question of asked) {
      expect(corpus.includes(question) || corpus.includes(question.replaceAll('"', '\\"'))).toBe(
        true,
      );
    }
    expect(file).not.toContain('sessionId');
  });

  it('can all be drawn', () => {
    expect(runs.length).toBeGreaterThan(100);
    for (const run of runs) {
      for (const row of traceRows(run).rows) {
        expect(Number.isFinite(row.startMs) && row.durationMs >= 0, run.runId).toBe(true);
      }
    }
  });
});
