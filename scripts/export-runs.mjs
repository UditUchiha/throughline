/**
 * Copies saved eval runs into `ui/public/runs.json` for the run viewer.
 *
 *   pnpm export:runs database/evals.db [more.db ...]
 *
 * An eval database starts as a copy of the developer's own, so it also holds questions typed by
 * hand. Only questions from `corpus/questions.yaml` are exported, and never a session id.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import yaml from 'js-yaml';

const OUT = 'ui/public/runs.json';

const paths = process.argv.slice(2);
if (paths.length === 0) {
  console.error('Name at least one database: pnpm export:runs database/evals.db');
  process.exit(1);
}

const { questions } = yaml.load(readFileSync('corpus/questions.yaml', 'utf8'));
const corpus = new Set(questions.map(({ question }) => question.trim()));

const runs = new Map();
for (const path of paths) {
  const db = new Database(path, { readonly: true, fileMustExist: true });
  const spansOf = db.prepare('SELECT * FROM run_spans WHERE run_id = ? ORDER BY started_at, rowid');
  for (const row of db.prepare('SELECT * FROM runs').all()) {
    if (corpus.has(row.question.trim()) && !runs.has(row.run_id)) {
      runs.set(row.run_id, toRun(row, spansOf.all(row.run_id)));
    }
  }
  db.close();
}

const sorted = [...runs.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
writeFileSync(OUT, `${JSON.stringify(sorted)}\n`);
console.log(`${sorted.length} runs written to ${OUT}`);

/** `TraceRun` in `ui/lib/trace.ts`. */
function toRun(row, spans) {
  // Short ids: a uuid does not compress, and these only link a step to its parent.
  const ids = new Map(spans.map((span, index) => [span.span_id, String(index)]));
  return {
    runId: row.run_id,
    question: row.question.trim(),
    startedAt: row.started_at,
    status: row.status,
    latencyMs: row.latency_ms,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    costUsd: row.cost_usd,
    models: JSON.parse(row.models_json),
    answer: JSON.parse(row.answer_json ?? 'null')?.text ?? null,
    error: row.error,
    spans: spans
      .filter((span) => span.kind !== 'run')
      .map((span) => ({
        spanId: ids.get(span.span_id),
        parentSpanId: ids.get(span.parent_span_id) ?? null,
        name: span.name,
        kind: span.kind,
        startedAt: span.started_at,
        durationMs: span.duration_ms,
        error: span.error,
        attributes: JSON.parse(span.attributes_json),
      })),
  };
}
