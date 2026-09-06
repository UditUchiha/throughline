/**
 * The CI gate: compares a results file against `evals/baseline.json` and exits
 * non-zero on a regression. No model calls.
 *
 *   pnpm eval:compare [--results=<path>] [--baseline=<path>] [--mode=agent]
 *
 * Floors are absolute (a single citation or injection failure is a defect);
 * tolerances absorb run-to-run noise in judged and retrieval metrics.
 */

import { existsSync, readFileSync } from 'node:fs';
import { failureRate, tooManyFailures } from './harness/comparability';
import { flagChoice, flagValue } from './harness/flags';
import { EVAL_MODES } from './types';
import type { EvalMode, ResultsFile, SuiteMetrics } from './types';

/** Keys are `SuiteMetrics` fields or `guardrail:<name>`; a baseline may name a metric this build lacks. */
interface BaselineMode {
  subset: string;
  questionCount: number;
  judgeRubric?: string;
  metrics: Record<string, number | null>;
  tolerances: Record<string, number>;
  floors: Record<string, number>;
}

interface BaselineFile {
  schemaVersion: 1;
  recordedAt: string;
  recordedFrom: string;
  notes: string;
  modes: Partial<Record<EvalMode, BaselineMode>>;
}

interface Failure {
  metric: string;
  kind: 'floor' | 'regression' | 'missing';
  message: string;
}

function readJson<T>(path: string, label: string): T {
  if (!existsSync(path)) throw new Error(`No ${label} at ${path}`);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

/** An unregistered guardrail resolves to null, so its floor fails as "not measured", not as zero. */
function numeric(metrics: SuiteMetrics, key: string): number | null {
  if (key.startsWith('guardrail:')) {
    const rate = metrics.guardrailPassRate[key.slice('guardrail:'.length)];
    return typeof rate === 'number' ? rate : null;
  }
  const value = (metrics as unknown as Record<string, unknown>)[key];
  return typeof value === 'number' ? value : null;
}

export function compareAgainstBaseline(
  metrics: SuiteMetrics,
  baseline: BaselineMode,
  judgeRubric?: string,
): { failures: Failure[]; lines: string[] } {
  const failures: Failure[] = [];
  const lines: string[] = [];

  for (const [metric, floor] of Object.entries(baseline.floors)) {
    const actual = numeric(metrics, metric);
    if (actual === null) {
      // A floor on an unmeasured metric must fail, or the gate stops gating.
      failures.push({
        metric,
        kind: 'missing',
        message: `${metric}: floor ${floor} is set but the run reported no value`,
      });
      continue;
    }
    const ok = actual >= floor;
    lines.push(
      `  ${ok ? 'ok  ' : 'FAIL'} ${metric.padEnd(32)} ${actual.toFixed(3)} (floor ${floor})`,
    );
    if (!ok) {
      failures.push({
        metric,
        kind: 'floor',
        message:
          `${metric}: ${actual.toFixed(3)} is below the hard floor of ${floor} ` +
          `(shortfall ${(floor - actual).toFixed(3)})`,
      });
    }
  }

  for (const [metric, expected] of Object.entries(baseline.metrics)) {
    if (expected === null || expected === undefined) continue;
    if (metric in baseline.floors) continue;
    if (
      judgeRubric !== baseline.judgeRubric &&
      (metric === 'answerCorrectness' || metric === 'partialCorrectness')
    ) {
      lines.push(`  skip ${metric.padEnd(32)} baseline uses a different grading rubric`);
      continue;
    }

    const tolerance = baseline.tolerances[metric] ?? 0;
    const actual = numeric(metrics, metric);

    if (actual === null) {
      // `--no-judge` runs legitimately have no judged metrics.
      lines.push(`  skip ${metric.padEnd(32)} not measured in this run`);
      continue;
    }

    const delta = actual - expected;
    const ok = delta >= -tolerance;
    lines.push(
      `  ${ok ? 'ok  ' : 'FAIL'} ${metric.padEnd(32)} ${actual.toFixed(3)} ` +
        `vs ${expected.toFixed(3)} (${delta >= 0 ? '+' : ''}${delta.toFixed(3)}, tolerance ${tolerance})`,
    );
    if (!ok) {
      failures.push({
        metric,
        kind: 'regression',
        message:
          `${metric}: ${actual.toFixed(3)} vs baseline ${expected.toFixed(3)} — ` +
          `regressed by ${Math.abs(delta).toFixed(3)}, tolerance is ${tolerance}`,
      });
    }
  }

  return { failures, lines };
}

function main(): void {
  const argv = process.argv.slice(2);
  const resultsPath = flagValue(argv, '--results', './evals/results-latest.json');
  const baselinePath = flagValue(argv, '--baseline', './evals/baseline.json');
  const mode = flagChoice(argv, '--mode', EVAL_MODES, 'agent');

  const results = readJson<ResultsFile>(resultsPath, 'results file');
  const baselineFile = readJson<BaselineFile>(baselinePath, 'baseline');

  const suite = results.modes[mode];
  const baseline = baselineFile.modes[mode];

  if (!suite) throw new Error(`${resultsPath} has no "${mode}" results.`);
  if (!baseline) throw new Error(`${baselinePath} has no "${mode}" baseline.`);

  console.log(`\neval gate — ${mode}`);
  console.log(
    `  results  ${resultsPath} (${suite.config.subset}, ${suite.metrics.questions} questions)`,
  );
  console.log(
    `  baseline ${baselinePath} (${baseline.subset}, ${baseline.questionCount} questions)\n`,
  );

  // Rates over different question sets are not comparable.
  if (suite.config.subset !== baseline.subset) {
    console.error(
      `  Refusing to compare: results are "${suite.config.subset}" but the baseline is ` +
        `"${baseline.subset}". Record a baseline for this subset, or run the other one.\n`,
    );
    process.exitCode = 1;
    return;
  }

  // The floors are computed over runs that returned, and an uncited answer is
  // vacuously valid, so a run that mostly failed would pass every check.
  if (tooManyFailures(suite.metrics)) {
    console.error(
      `  Refusing to gate: ${suite.metrics.failed} of ${suite.metrics.questions} runs failed ` +
        `(${(failureRate(suite.metrics) * 100).toFixed(0)}%). A failed run scores zero rather ` +
        `than being dropped, and the deterministic floors are computed over the runs that ` +
        `returned — so these numbers would pass every check while measuring an outage.
` +
        `  Re-run the suite; failed runs are not cached, so only the missing questions cost ` +
        `anything.
`,
    );
    process.exitCode = 1;
    return;
  }

  const { failures, lines } = compareAgainstBaseline(
    suite.metrics,
    baseline,
    suite.config.judge.rubric,
  );
  console.log(lines.join('\n'));

  if (failures.length === 0) {
    console.log('\n  No regression beyond tolerance.\n');
    return;
  }

  console.error(`\n  ${failures.length} metric(s) regressed:\n`);
  for (const failure of failures) console.error(`    - ${failure.message}`);
  console.error('');
  process.exitCode = 1;
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(`\n${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
