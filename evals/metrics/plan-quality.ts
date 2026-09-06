import type { CorpusSource } from '../../src/common/types/knowledge.types';
import type { EvalQuestion, EvalRun, QuestionResult } from '../types';

/**
 * Source coverage is measured on retrieved evidence, not on the tools the plan
 * named: a `mail_search` that returns nothing has not covered `mail`.
 * `meetsMinHops` is a floor; extra rounds are a cost, not a correctness problem.
 */
export function scorePlan(run: EvalRun, question: EvalQuestion): QuestionResult['plan'] {
  const retrievedSources = new Set<CorpusSource>(
    run.evidence.map((e) => e.source).filter((source): source is CorpusSource => source !== null),
  );

  const missingSources = question.requiredSources.filter((source) => !retrievedSources.has(source));

  return {
    subQuestionCount: run.subQuestions.length,
    hopsUsed: run.hops,
    meetsMinHops: run.hops >= question.minHops,
    // Null when no source is required, so the unanswerable set adds no vacuous 1.0.
    sourceCoverage:
      question.requiredSources.length === 0
        ? null
        : (question.requiredSources.length - missingSources.length) /
          question.requiredSources.length,
    missingSources,
  };
}

/**
 * Retrieval rounds beyond the first. Not `state.hops`, which counts `reflect`
 * passes and is one higher on every agent run, so the control would be compared
 * against the graph's shape rather than its behaviour.
 */
export function extraRetrievalRounds(subQuestions: { hop: number }[]): number {
  return Math.max(0, ...subQuestions.map((sq) => sq.hop));
}
