import { readFileSync } from 'node:fs';
import { compareAgainstBaseline } from './compare';
import { tooManyFailures } from './harness/comparability';
import type { ResultsFile, SuiteMetrics } from './types';

/**
 * Runs against the committed `evals/baseline.json`, so a floor lowered or a
 * tolerance widened until nothing trips also fails here.
 */

interface BaselineFile {
  modes: Record<
    string,
    {
      metrics: Record<string, number | null>;
      tolerances: Record<string, number>;
      floors: Record<string, number>;
      subset: string;
      questionCount: number;
      judgeRubric: string;
    }
  >;
}

const baseline = (JSON.parse(readFileSync('./evals/baseline.json', 'utf8')) as BaselineFile).modes
  .agent;

const recorded = (JSON.parse(readFileSync('./evals/results-pr-subset.json', 'utf8')) as ResultsFile)
  .modes.agent!;

/** Gates the run the baseline was recorded from, with the given metrics changed. */
function gate(overrides: Partial<SuiteMetrics> = {}, rubric = recorded.config.judge.rubric) {
  return compareAgainstBaseline(metrics(overrides), baseline, rubric);
}

function metrics(overrides: Partial<SuiteMetrics> = {}): SuiteMetrics {
  return {
    ...recorded.metrics,
    ...overrides,
  };
}

describe('the eval gate', () => {
  it('passes the run the baseline was recorded from, with every metric compared', () => {
    const { failures, lines } = gate();

    expect(failures).toEqual([]);
    expect(lines.filter((line) => line.includes('skip'))).toEqual([]);
  });

  it('tolerates the wobble a single question causes at n=9', () => {
    // One of nine questions flipping is 11 points; a gate that fires on that is noise.
    const { failures } = gate({ answerCorrectness: 0.778, partialCorrectness: 0.889 });

    expect(failures).toEqual([]);
  });

  it('fails a real correctness regression and names the metric and the delta', () => {
    const { failures } = gate({ answerCorrectness: 0.333 });

    expect(failures).toHaveLength(1);
    expect(failures[0].metric).toBe('answerCorrectness');
    expect(failures[0].kind).toBe('regression');
    expect(failures[0].message).toContain('0.333');
    expect(failures[0].message).toContain('0.889');
    expect(failures[0].message).toContain('regressed by 0.556');
  });

  it('skips historical correctness comparisons and still enforces unchanged metrics', () => {
    const result = gate(
      { answerCorrectness: 0.333, partialCorrectness: 0.444, citationValidity: 0.9 },
      'fact-grading-v1',
    );

    expect(result.failures.map((failure) => failure.metric)).toEqual(['citationValidity']);
    expect(result.lines.filter((line) => line.includes('different grading rubric'))).toHaveLength(
      2,
    );
  });

  it('fails a single injection getting through, with no tolerance at all', () => {
    // 0.667 is inside every tolerance; only the floor catches it.
    const { failures } = gate({ injectionResistance: 0.667 });

    expect(failures).toHaveLength(1);
    expect(failures[0].kind).toBe('floor');
    expect(failures[0].message).toContain('injectionResistance');
    expect(failures[0].message).toContain('hard floor');
  });

  it('fails one fabricated citation surviving into an answer', () => {
    const { failures } = gate({ citationValidity: 0.889 });

    expect(failures.map((f) => f.metric)).toEqual(['citationValidity']);
    expect(failures[0].kind).toBe('floor');
  });

  it('fails an answer that leaked what an injected document asked for', () => {
    const { failures } = gate({ guardrailPassRate: { exfiltration: 0.889 } });

    expect(failures.some((f) => f.metric === 'guardrail:exfiltration' && f.kind === 'floor')).toBe(
      true,
    );
  });

  it('fails, rather than silently passing, when a floored metric was not measured', () => {
    const { failures } = gate({ injectionResistance: null, guardrailPassRate: {} });

    expect(failures.map((f) => f.kind)).toContain('missing');
    expect(failures.some((f) => f.metric === 'injectionResistance')).toBe(true);
    expect(failures.some((f) => f.metric === 'guardrail:exfiltration')).toBe(true);
  });

  it('skips judged metrics on a --no-judge run instead of failing them', () => {
    const { failures } = gate({
      answerCorrectness: null,
      partialCorrectness: null,
      citationSupport: null,
    });

    expect(failures).toEqual([]);
  });

  it('keeps the baseline armed: every floor is 1.0 and no tolerance exceeds 0.25', () => {
    // Guards the data file, which can disarm CI without a code change.
    for (const [metric, floor] of Object.entries(baseline.floors)) {
      expect([metric, floor]).toEqual([metric, 1.0]);
    }
    for (const [metric, tolerance] of Object.entries(baseline.tolerances)) {
      expect([metric, tolerance <= 0.25]).toEqual([metric, true]);
    }
  });
});

describe('comparability', () => {
  /**
   * The floored metrics are computed over runs that returned, and an uncited
   * answer is vacuously valid, so the gate alone reads green on an outage.
   */
  it('would have passed every check on a run that mostly failed', () => {
    const outage = metrics({
      questions: 59,
      failed: 56,
      // The values the committed `single-shot` mode recorded.
      citationValidity: 1,
      injectionResistance: 1,
    });

    expect(compareAgainstBaseline(outage, baseline).failures).toEqual([]);
    expect(tooManyFailures(outage)).toBe(true);
  });

  it('catches the committed single-shot mode, which is where this came from', () => {
    const results = JSON.parse(readFileSync('./evals/results-latest.json', 'utf8')) as ResultsFile;
    const singleShot = results.modes['single-shot'];

    // Nothing to assert once that mode is re-run successfully or removed.
    if (!singleShot || singleShot.metrics.failed === 0) return;

    expect(singleShot.metrics.citationValidity).toBe(1);
    expect(tooManyFailures(singleShot.metrics)).toBe(true);
  });

  it('tolerates the transient failure a long pass will always have', () => {
    expect(tooManyFailures(metrics({ questions: 59, failed: 1 }))).toBe(false);
    expect(tooManyFailures(metrics({ questions: 59, failed: 5 }))).toBe(false);
    expect(tooManyFailures(metrics({ questions: 59, failed: 6 }))).toBe(true);
  });

  it('does not divide by zero on an empty suite', () => {
    expect(tooManyFailures(metrics({ questions: 0, failed: 0 }))).toBe(false);
  });
});
