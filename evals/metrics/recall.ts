import type { EvalQuestion, EvalRun, QuestionResult } from '../types';

/**
 * Recall@k as set membership: expected `docId`s from the answer key against the
 * `docId`s retrieved. `k` is whatever the run retrieved across all its calls,
 * before `synthesize` trims, so a document cut from the prompt still counts.
 */
export function scoreRecall(run: EvalRun, question: EvalQuestion): QuestionResult['recall'] {
  const expected = [...question.expectedDocIds];
  const retrieved = [
    ...new Set(run.evidence.map((e) => e.docId).filter((id): id is string => id !== null)),
  ];
  const retrievedSet = new Set(retrieved);
  const hits = expected.filter((docId) => retrievedSet.has(docId));

  return {
    expected,
    retrieved,
    hits,
    // Null, not 1: the unanswerable set has no expected documents.
    value: expected.length === 0 ? null : hits.length / expected.length,
  };
}
