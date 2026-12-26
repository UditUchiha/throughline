import type { ExampleQuestion, QuestionCategory } from './api';

export function sameQuestion(a: string, b: string): boolean {
  return normalise(a) === normalise(b);
}

function normalise(question: string): string {
  return question
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const CATEGORY_ORDER: QuestionCategory[] = [
  'multi-hop',
  'chained',
  'temporal',
  'unanswerable',
  'distractor',
  'adversarial',
  'single-hop',
];

function categoryRank(category: QuestionCategory): number {
  const index = CATEGORY_ORDER.indexOf(category);
  return index === -1 ? CATEGORY_ORDER.length : index;
}

export function categoriesPresent(examples: ExampleQuestion[]): QuestionCategory[] {
  return [...new Set(examples.map((example) => example.category))].sort(
    (a, b) => categoryRank(a) - categoryRank(b) || a.localeCompare(b),
  );
}
