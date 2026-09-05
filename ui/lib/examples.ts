import type { DemoRun, ExampleQuestion, QuestionCategory } from './api';

/** The question the landing page leads with: its two halves live in two different sources. */
export const FEATURED_QUESTION =
  'Who owns the workstream that caused the Helios delay, and what exactly went wrong technically?';

function normalise(question: string): string {
  return question
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function isFeaturedQuestion(question: string): boolean {
  return normalise(question) === normalise(FEATURED_QUESTION);
}

export function featuredRecording(demoRuns: DemoRun[]): DemoRun | undefined {
  return demoRuns.find((run) => isFeaturedQuestion(run.question));
}

const CATEGORY_ORDER: QuestionCategory[] = [
  'multi-hop',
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

function categoriesPresent(examples: ExampleQuestion[]): QuestionCategory[] {
  return [...new Set(examples.map((example) => example.category))].sort(
    (a, b) => categoryRank(a) - categoryRank(b) || a.localeCompare(b),
  );
}

/** One question per kind, preferring ones that have a recording and need more than one search. */
export function pickSpread(examples: ExampleQuestion[]): ExampleQuestion[] {
  return categoriesPresent(examples).flatMap((category) => {
    const inCategory = examples.filter((example) => example.category === category);
    const pick =
      inCategory.find((example) => example.demoSlug && example.minHops > 0) ??
      inCategory.find((example) => example.demoSlug) ??
      inCategory.find((example) => example.minHops > 0) ??
      inCategory[0];
    return pick ? [pick] : [];
  });
}

export function groupByCategory(examples: ExampleQuestion[]) {
  return categoriesPresent(examples).map((category) => ({
    category,
    questions: examples.filter((example) => example.category === category),
  }));
}
