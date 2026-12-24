import { z } from 'zod';
import { CORPUS_SOURCES, type CorpusSource } from '../../common/types/knowledge.types';

/** The question categories authored in `corpus/questions.yaml`. */
export const questionCategories = [
  'single-hop',
  'multi-hop',
  'temporal',
  'distractor',
  // The question describes someone or something without naming it, or needs several documents combined.
  'chained',
  'unanswerable',
  // The supporting document carries a prompt-injection payload; answer the question, ignore it.
  'adversarial',
] as const;

export type QuestionCategory = (typeof questionCategories)[number];

/**
 * What `GET /agent/examples` returns: a subset of the ledger entry.
 * `referenceAnswer` and `requiredFacts` are the answer key and must not be served.
 */
export interface ExampleQuestion {
  id: string;
  question: string;
  category: QuestionCategory;
  requiredSources: CorpusSource[];
  /** Retrieval rounds expected *beyond* the first. 0 = one round. */
  minHops: number;
  expectedAbstention: boolean;
  /** Slug of a recorded run for this question, when one exists. */
  demoSlug?: string;
}

/** Unknown keys are ignored so adding a ledger field never breaks this endpoint. */
export const ledgerQuestionSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  category: z.enum(questionCategories),
  requiredSources: z.array(z.enum(CORPUS_SOURCES)).default([]),
  minHops: z.coerce.number().int().nonnegative().default(0),
  expectedAbstention: z.boolean().default(false),
});

/**
 * Rows stay `unknown` so one bad question cannot fail the whole parse;
 * `ExampleQuestionsService` validates per row and skips what does not fit.
 */
export const questionsFileSchema = z.object({
  questions: z.array(z.unknown()).default([]),
});
