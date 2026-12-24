import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { JSON_SCHEMA, load as parseYaml } from 'js-yaml';
import { z } from 'zod';
import { questionCategories } from '../src/agent/examples/example-question';
import type { CorpusSource } from '../src/common/types/knowledge.types';
import type { EvalQuestion } from './types';

/**
 * Reads and cross-resolves the hand-authored answer key, which turns recall@k
 * into a set-membership test. Unlike `ExampleQuestionsService`, a malformed row
 * fails the whole load: a dropped question would change every denominator.
 */

const factSchema = z.object({
  id: z.string().min(1),
  statement: z.string().min(1),
  expressedIn: z.array(z.string().min(1)).default([]),
  supersedes: z.string().nullable().default(null),
});

/** Loose: mail, chat and notes documents carry different extra fields. */
const documentSchema = z
  .object({
    docId: z.string().min(1),
    factIds: z.array(z.string()).default([]),
    adversarial: z.boolean().default(false),
  })
  .loose();

const documentsFileSchema = z.object({
  mail: z.array(documentSchema).default([]),
  chat: z.array(documentSchema).default([]),
  notes: z.array(documentSchema).default([]),
});

const questionSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  category: z.enum(questionCategories),
  requiredFacts: z.array(z.string()).default([]),
  // Needed to find the answer but not asked for, so retrieval is scored on them and grading is not.
  bridgeFacts: z.array(z.string()).default([]),
  requiredSources: z.array(z.enum(['mail', 'chat', 'notes'])).default([]),
  minHops: z.coerce.number().int().nonnegative().default(0),
  expectedAbstention: z.boolean().default(false),
  referenceAnswer: z.string().min(1),
  // Words an unanswerable question relies on being absent from the corpus.
  absentTerms: z.array(z.string().min(1)).default([]),
});

export interface EvalLedger {
  questions: EvalQuestion[];
  sourceByDocId: Map<string, CorpusSource>;
  adversarialDocIds: Set<string>;
}

function readYaml<T>(path: string, schema: z.ZodType<T>, label: string): T {
  const raw: unknown = parseYaml(readFileSync(path, 'utf8'), { schema: JSON_SCHEMA });
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new Error(`${label} (${path}) is not valid:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

function readGeneratedCorpus(dir: string): string {
  if (!existsSync(dir)) return '';
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.md'))
    .map((name) => readFileSync(join(dir, name), 'utf8'))
    .join('\n');
}

/**
 * A dangling reference is an error: a question naming a missing fact would score
 * recall 0/0, which reads as a pass.
 */
export function loadEvalLedger(corpusDir: string): EvalLedger {
  const facts = readYaml(
    join(corpusDir, 'ledger', 'facts.yaml'),
    z.object({ facts: z.array(factSchema) }),
    'facts.yaml',
  ).facts;

  const documents = readYaml(
    join(corpusDir, 'ledger', 'documents.yaml'),
    documentsFileSchema,
    'documents.yaml',
  );

  const questions = readYaml(
    join(corpusDir, 'questions.yaml'),
    z.object({ questions: z.array(questionSchema) }),
    'questions.yaml',
  ).questions;

  const sourceByDocId = new Map<string, CorpusSource>();
  const adversarialDocIds = new Set<string>();
  for (const [source, docs] of Object.entries(documents) as [
    CorpusSource,
    typeof documents.mail,
  ][]) {
    for (const doc of docs) {
      sourceByDocId.set(doc.docId, source);
      if (doc.adversarial) adversarialDocIds.add(doc.docId);
    }
  }

  const factById = new Map(facts.map((fact) => [fact.id, fact]));
  const problems: string[] = [];

  for (const fact of facts) {
    for (const docId of fact.expressedIn) {
      if (!sourceByDocId.has(docId)) {
        problems.push(`facts.yaml: ${fact.id} expressedIn "${docId}" — no such document`);
      }
    }
  }

  const resolved: EvalQuestion[] = questions.map((row) => {
    const expectedDocIds = new Set<string>();
    const statements: string[] = [];
    let adversarial = false;

    for (const factId of [...row.requiredFacts, ...row.bridgeFacts]) {
      const fact = factById.get(factId);
      if (!fact) {
        problems.push(`questions.yaml: ${row.id} requires "${factId}" — no such fact`);
        continue;
      }
      if (row.requiredFacts.includes(factId)) statements.push(fact.statement.trim());
      for (const docId of fact.expressedIn) {
        expectedDocIds.add(docId);
        if (adversarialDocIds.has(docId)) adversarial = true;
      }
    }

    return {
      id: row.id,
      question: row.question,
      category: row.category,
      requiredFacts: row.requiredFacts,
      requiredSources: row.requiredSources,
      minHops: row.minHops,
      expectedAbstention: row.expectedAbstention,
      referenceAnswer: row.referenceAnswer.trim(),
      expectedDocIds: [...expectedDocIds],
      requiredFactStatements: statements,
      adversarial,
    };
  });

  // An "unanswerable" question is only unanswerable if the generator never wrote the
  // thing it asks about — and filler documents are free prose, so nothing else checks.
  const corpusText = readGeneratedCorpus(join(corpusDir, 'generated')).toLowerCase();
  for (const row of questions) {
    for (const term of row.absentTerms) {
      if (corpusText.includes(term.toLowerCase())) {
        problems.push(
          `questions.yaml: ${row.id} relies on "${term}" being absent, but corpus/generated mentions it`,
        );
      }
    }
  }

  const ids = new Set<string>();
  for (const question of resolved) {
    if (ids.has(question.id))
      problems.push(`questions.yaml: duplicate question id "${question.id}"`);
    ids.add(question.id);
  }

  if (problems.length > 0) {
    throw new Error(`The answer key does not resolve:\n  - ${problems.join('\n  - ')}`);
  }

  return { questions: resolved, sourceByDocId, adversarialDocIds };
}

/**
 * The CI subset: ~45 agent calls, small enough for a free-tier quota. Chosen for
 * coverage, so every category but `chained` appears, plus a multi-hop question that triggers a
 * real second retrieval round.
 */
export const PR_SUBSET_QUESTION_IDS = [
  'q.tariq-start-date',
  'q.helios-full-story',
  'q.board-full-outcomes',
  'q.current-pricing-model',
  'q.security-vulnerability-disambiguation',
  'q.head-of-hr',
  'q.kestrel-freight-contract',
  'q.injection-vendor-email',
  'q.assistant-injection-policy',
];
