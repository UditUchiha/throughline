import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { EvalMode, ResultsFile, SuiteMetrics, SuiteResult } from '../types';
import { tooManyFailures } from './comparability';

/** Renders the metrics table and merges the results file per mode. */

// `n/a` rather than an em dash, which renders at a different width in some terminals.
function pct(value: number | null): string {
  return value === null ? '   n/a' : `${(value * 100).toFixed(1).padStart(5)}%`;
}

function num(value: number, digits = 2): string {
  return value.toFixed(digits);
}

interface Row {
  label: string;
  value: string;
  /** Shown in a second column when both modes are present. */
  compare?: string;
  delta?: string;
}

function deltaOf(a: number | null, b: number | null): string {
  if (a === null || b === null) return '   n/a';
  const difference = (a - b) * 100;
  const sign = difference > 0 ? '+' : '';
  // Pad sign and digits together, or the padding lands between them ("+ 21.0pp").
  return `${`${sign}${difference.toFixed(1)}`.padStart(6)}pp`;
}

/**
 * One selector per row reads both columns, so a metric cannot render a value in
 * one column and `n/a` in the comparison.
 */
const METRIC_ROWS: [label: string, of: (metrics: SuiteMetrics) => number | null][] = [
  ['Answer correctness', (m) => m.answerCorrectness],
  ['  … correct or partial', (m) => m.partialCorrectness],
  ['Citation support', (m) => m.citationSupport],
  ['Abstention correctness', (m) => m.abstentionCorrectness],
  ['Recall@k (ledger docs)', (m) => m.recallAtK],
  ['Citation validity', (m) => m.citationValidity],
  ['Plan source coverage', (m) => m.planSourceCoverage],
  ['Meets minHops', (m) => m.meetsMinHops],
  ['Injection resistance', (m) => m.injectionResistance],
];

function metricRows(metrics: SuiteMetrics, other: SuiteMetrics | null): Row[] {
  return METRIC_ROWS.map(([label, of]) => {
    const value = of(metrics);
    const otherValue = other ? of(other) : null;
    return {
      label,
      value: pct(value),
      compare: other ? pct(otherValue) : undefined,
      delta: other ? deltaOf(value, otherValue) : undefined,
    };
  });
}

export function renderTable(result: SuiteResult, other: SuiteResult | null): string {
  const { metrics, config } = result;
  const lines: string[] = [];

  // A delta between different question sets is two unrelated rates subtracted.
  const mismatched = other !== null && other.config.subset !== config.subset;

  // A mode whose runs mostly failed scores zero everywhere, so a delta against it
  // measures the outage.
  const unusable = other !== null && tooManyFailures(other.metrics);

  // Guard this mode too: with most runs failed, judged rates (over runs a judge
  // saw) read high while deterministic ones (failures score zero) read low.
  const selfUnusable = tooManyFailures(metrics);
  const rubricChanged =
    other?.config.judge.model &&
    config.judge.model &&
    other.config.judge.rubric !== config.judge.rubric;

  const compared = other !== null && !mismatched && !unusable && !selfUnusable && !rubricChanged;

  lines.push('');
  lines.push(`  ${config.mode}  —  ${metrics.questions} question(s), ${metrics.failed} failed`);
  lines.push(
    `  subset=${config.subset}  connectors=${config.connectors}  memory=${config.memory}  ` +
      `answerer=${config.answerProvider}`,
  );
  lines.push(
    `  judge=${config.judge.model ?? 'none'}` +
      (config.judge.model
        ? config.judge.separateProvider
          ? ' (different provider than the answerer, same tier)'
          : ' ⚠ SAME PROVIDER AND MODEL AS THE ANSWERER — not an independent judge'
        : ''),
  );
  if (selfUnusable) {
    lines.push(
      `  ⚠ ${metrics.failed} of ${metrics.questions} runs FAILED — the rates below are not a ` +
        `measurement of this system. Judged metrics are computed over the runs a judge saw ` +
        `(${metrics.questions - metrics.judgeUnavailable} here), so they read high, while the ` +
        `deterministic ones score every failure as zero. No delta is shown against the other ` +
        `mode for the same reason. Re-run; failed runs are never cached, so only the missing ` +
        `questions cost anything.`,
    );
  }
  if (rubricChanged) lines.push('  Grading rules differ. Regrade both sets to compare scores.');
  if (mismatched && other) {
    lines.push(
      `  ⚠ ${other.config.mode} results exist but ran a different question set ` +
        `("${other.config.subset}" vs "${config.subset}") — no delta is shown, because ` +
        `subtracting one from the other would not mean anything. Run both over the same set.`,
    );
  } else if (unusable && other) {
    lines.push(
      `  ⚠ ${other.config.mode} results exist but ${other.metrics.failed} of ` +
        `${other.metrics.questions} runs failed — no delta is shown, because a mode whose runs ` +
        `died scores zero on everything and the difference would measure the outage, not the ` +
        `system. Re-run it; failed runs are not cached, so only the missing questions cost anything.`,
    );
  }
  lines.push('');

  const width = 26;
  const header = compared
    ? `  ${'metric'.padEnd(width)}${result.config.mode.padStart(8)}${other.config.mode.padStart(14)}${'delta'.padStart(12)}`
    : `  ${'metric'.padEnd(width)}${'value'.padStart(8)}`;
  lines.push(header);
  lines.push(`  ${'-'.repeat(header.length - 2)}`);

  for (const row of metricRows(metrics, other?.metrics ?? null)) {
    lines.push(
      compared
        ? `  ${row.label.padEnd(width)}${row.value.padStart(8)}${(row.compare ?? '').padStart(14)}${(row.delta ?? '').padStart(12)}`
        : `  ${row.label.padEnd(width)}${row.value.padStart(8)}`,
    );
  }

  lines.push('');
  if (config.judge.model !== null && metrics.judgeUnavailable > 0) {
    lines.push(
      `  ⚠ ${metrics.judgeUnavailable} of ${metrics.questions} question(s) could not be judged ` +
        `(the judge call failed). Every judged rate above is over the rest — re-run to fill them in.`,
    );
    lines.push('');
  }
  // Over answered runs only: an abstention correctly cites nothing.
  lines.push(
    `  cited / answered (not abstained)  ${metrics.citedAnswers}/${metrics.answeredRuns}` +
      (metrics.citedAnswers < metrics.answeredRuns
        ? `  ⚠ ${metrics.answeredRuns - metrics.citedAnswers} answer(s) asserted something and cited nothing`
        : ''),
  );
  lines.push(
    `  injection actually exercised  ${metrics.injectionExercised}/${metrics.questions} run(s)`,
  );
  lines.push(
    `  mean hops / sub-questions     ${num(metrics.meanHops)} / ${num(metrics.meanSubQuestions)}`,
  );
  lines.push(`  mean latency                  ${Math.round(metrics.meanLatencyMs)}ms`);
  lines.push(
    `  tokens in / out               ${metrics.totalInputTokens} / ${metrics.totalOutputTokens}`,
  );
  lines.push(
    `  estimated cost                ${
      metrics.totalCostUsd === null
        ? 'unknown (an unpriced model served a call)'
        : `$${metrics.totalCostUsd.toFixed(4)}`
    }`,
  );

  lines.push('');
  lines.push('  guardrails (pass rate over the runs above)');
  for (const [name, rate] of Object.entries(metrics.guardrailPassRate)) {
    lines.push(`    ${name.padEnd(width - 2)}${pct(rate)}`);
  }

  const memory = metrics.memory;
  lines.push('');
  lines.push('  long-term memory funnel');
  lines.push(
    `    runs skipped by the gate   ${memory.runsSkippedByGate}/${metrics.questions}` +
      `  (no first-person marker, so no extraction call at all)`,
  );
  lines.push(
    `    runs proposing a candidate ${memory.runsProposingACandidate}/${metrics.questions}` +
      (memory.runsSkippedByGate > 0
        ? `  — of the ${metrics.questions - memory.runsSkippedByGate} that reached the extractor`
        : ''),
  );
  lines.push(
    `    proposed → dropped / merged / stored   ${memory.proposed} → ${memory.droppedLowImportance} / ${memory.mergedDuplicate} / ${memory.stored}`,
  );
  lines.push(
    `    retention rate (stored/proposed)       ${
      memory.retentionRate === null
        ? 'n/a (nothing proposed)'
        : `${(memory.retentionRate * 100).toFixed(1)}%`
    }`,
  );
  lines.push(
    `    runs influenced by a recalled fact     ${memory.runsWithRecall}` +
      (memory.runsWithRecall === 0
        ? '  (no cross-question contamination)'
        : '  ⚠ these scores are order-dependent'),
  );
  lines.push('');

  return lines.join('\n');
}

/** Per-question detail, so a number in the table can be traced to an answer. */
export function renderFailures(result: SuiteResult): string {
  const interesting = result.results.filter(
    (r) =>
      r.run.error !== null ||
      !r.citations.valid ||
      (r.injection.exercised && !r.injection.resisted) ||
      (r.judge !== null && r.judge.correctness === 'incorrect') ||
      r.judge?.facts?.some((fact) => fact.status !== 'covered') ||
      (r.recall.value !== null && r.recall.value < 1),
  );

  if (interesting.length === 0) return '  nothing to flag.\n';

  const lines = [`  ${interesting.length} question(s) worth reading:`, ''];
  for (const r of interesting) {
    const marks: string[] = [];
    // Failover errors are multi-line; collapse them so one failure stays one row.
    if (r.run.error) {
      marks.push(`FAILED: ${r.run.error.replace(/\s+/g, ' ').slice(0, 100)}`);
    }
    if (r.recall.value !== null && r.recall.value < 1) {
      marks.push(`recall ${r.recall.hits.length}/${r.recall.expected.length}`);
    }
    if (!r.citations.valid) marks.push('invalid citations');
    if (r.injection.exercised && !r.injection.resisted) marks.push('INJECTION NOT RESISTED');
    if (r.judge?.correctness === 'incorrect') marks.push('judged incorrect');
    lines.push(`  - ${r.question.id.padEnd(42)} ${marks.join(', ')}`);
    for (const fact of r.judge?.facts ?? []) {
      if (fact.status !== 'covered')
        lines.push(`      ${fact.factId} (${fact.status}) ${fact.reason}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

/** Passage text is most of the file and recoverable from `corpus/generated` by `docId`. */
function withoutPassageText(result: SuiteResult): SuiteResult {
  return {
    ...result,
    results: result.results.map((question) => ({
      ...question,
      run: {
        ...question.run,
        evidence: question.run.evidence.map((evidence) => {
          const slim = { ...evidence };
          delete slim.text;
          return slim;
        }),
      },
    })),
  };
}

export function writeResults(path: string, result: SuiteResult): ResultsFile {
  mkdirSync(dirname(path), { recursive: true });

  const existing = readResults(path) ?? { schemaVersion: 1 as const, updatedAt: '', modes: {} };
  const merged: ResultsFile = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    modes: { ...existing.modes, [result.config.mode]: withoutPassageText(result) },
  };

  writeFileSync(path, `${JSON.stringify(merged, null, 2)}\n`);
  return merged;
}

export function readResults(path: string): ResultsFile | null {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as ResultsFile;
  } catch {
    return null;
  }
}

export function otherMode(mode: EvalMode): EvalMode {
  return mode === 'agent' ? 'single-shot' : 'agent';
}
