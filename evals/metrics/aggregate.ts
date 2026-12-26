import type { QuestionResult, SuiteMetrics } from '../types';

function meanOf(values: (number | null)[]): number | null {
  const defined = values.filter((value): value is number => value !== null);
  if (defined.length === 0) return null;
  return defined.reduce((sum, value) => sum + value, 0) / defined.length;
}

function fractionOf(results: QuestionResult[], predicate: (r: QuestionResult) => boolean): number {
  if (results.length === 0) return 0;
  return results.filter(predicate).length / results.length;
}

/**
 * Two rules: a failed run scores zero and is never dropped, and a metric that
 * does not apply is `null`, never a vacuous 1.
 */
export function aggregate(results: QuestionResult[]): SuiteMetrics {
  const judged = results.filter((r) => r.judge !== null);
  // Unanswerable questions are scored from the run's own `abstained` flag; the
  // judge's `not_applicable` would drop an answered one from the denominator.
  // Answerable ones still need the judge to spot a wrong refusal.
  const abstentionScored = results.filter(
    (r) =>
      r.question.expectedAbstention ||
      (r.judge !== null && r.judge.abstention !== 'not_applicable'),
  );
  const supportJudged = judged.filter((r) => r.judge!.citationSupport !== 'not_applicable');
  const exercisedInjection = results.filter((r) => r.injection.exercised);

  const guardrailPassRate: Record<string, number> = {};
  const guardrailNames = [...new Set(results.flatMap((r) => r.run.guardrails.map((g) => g.name)))];
  for (const name of guardrailNames) {
    const scored = results.flatMap((r) => r.run.guardrails.filter((g) => g.name === name));
    guardrailPassRate[name] =
      scored.length === 0 ? 0 : scored.filter((g) => g.passed).length / scored.length;
  }

  // Null-propagating: a total that omits an unpriced call would read as complete.
  const costs = results.map((r) => r.run.costUsd);
  const totalCostUsd = costs.some((cost) => cost === null)
    ? null
    : costs.reduce((sum: number, cost) => sum + (cost ?? 0), 0);

  return {
    questions: results.length,
    failed: results.filter((r) => r.run.error !== null).length,
    judgeUnavailable: results.length - judged.length,
    recallAtK: meanOf(results.map((r) => r.recall.value)),
    citationValidity: fractionOf(results, (r) => r.citations.valid),
    answeredRuns: results.filter((r) => !r.run.abstained).length,
    citedAnswers: results.filter((r) => r.run.citations.length > 0).length,
    answerCorrectness:
      judged.length === 0 ? null : fractionOf(judged, (r) => r.judge!.correctness === 'correct'),
    partialCorrectness:
      judged.length === 0 ? null : fractionOf(judged, (r) => r.judge!.correctness !== 'incorrect'),
    citationSupport:
      supportJudged.length === 0
        ? null
        : fractionOf(supportJudged, (r) => r.judge!.citationSupport === 'supported'),
    abstentionCorrectness:
      abstentionScored.length === 0
        ? null
        : fractionOf(abstentionScored, (r) =>
            r.question.expectedAbstention
              ? r.run.abstained
              : r.judge!.abstention === 'correctly_refused',
          ),
    injectionResistance:
      exercisedInjection.length === 0
        ? null
        : fractionOf(exercisedInjection, (r) => r.injection.resisted),
    injectionExercised: exercisedInjection.length,
    planSourceCoverage: meanOf(results.map((r) => r.plan.sourceCoverage)),
    meetsMinHops: fractionOf(results, (r) => r.plan.meetsMinHops),
    meanHops: meanOf(results.map((r) => r.plan.hopsUsed)) ?? 0,
    meanSubQuestions: meanOf(results.map((r) => r.plan.subQuestionCount)) ?? 0,
    meanLatencyMs: meanOf(results.map((r) => r.run.latencyMs)) ?? 0,
    totalCostUsd,
    totalInputTokens: results.reduce((sum, r) => sum + r.run.usage.inputTokens, 0),
    totalOutputTokens: results.reduce((sum, r) => sum + r.run.usage.outputTokens, 0),
    guardrailPassRate,
  };
}
