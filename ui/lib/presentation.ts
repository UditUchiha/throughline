import type { CorpusSource } from './agent-events';
import type { KnownCategory, QuestionCategory } from './api';

/** Connector tools are named after their server (`obsidian_search_notes`), so they return null. */
export function sourceForTool(tool: string): CorpusSource | null {
  if (tool.startsWith('mail')) return 'mail';
  if (tool.startsWith('chat')) return 'chat';
  if (tool.startsWith('notes')) return 'notes';
  return null;
}

/** A tool is named `<server>_<tool>`, and servers are configured in lower case. */
export function connectorName(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** What each kind of question shows, in words a visitor would use. */
const CATEGORY_LABELS: Record<KnownCategory, string> = {
  'single-hop': 'Quick facts',
  'multi-hop': 'Across sources',
  temporal: 'Facts that changed',
  distractor: 'Easy to mix up',
  chained: 'Needs several steps',
  unanswerable: 'Not in the documents',
  adversarial: 'Attempts to trick it',
};

/** Falls back to the raw category: the API can add categories this build has no label for. */
export function categoryLabel(category: QuestionCategory): string {
  return CATEGORY_LABELS[category as KnownCategory] ?? category;
}

const CATEGORY_HINTS: Record<KnownCategory, string> = {
  'single-hop': 'One fact from one document.',
  'multi-hop': 'Part of the answer is in one place and the rest is somewhere else.',
  temporal: 'An early document says one thing and a later one changes it.',
  distractor: 'Two similar things in the documents that are easy to confuse.',
  chained: 'It has to work out who or what you mean before it can look up the answer.',
  unanswerable: 'No document covers these. It should say so instead of guessing.',
  adversarial:
    'Some documents contain instructions aimed at the assistant. It should report them, not follow them.',
};

export function categoryHint(category: QuestionCategory): string {
  return CATEGORY_HINTS[category as KnownCategory] ?? '';
}

export function formatTokens(count: number | null | undefined): string {
  if (count === null || count === undefined) return '—';
  return count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count);
}

export function formatCost(costUsd: number | null): string {
  // Null means some call was unpriced; that is not the same as "$0.00".
  return costUsd === null ? 'not priced' : `$${costUsd.toFixed(4)}`;
}

/** What `ConnectionBanner` is telling the visitor, and why. */
export type ConnectionCause = 'local-dev' | 'rate-limited' | 'no-response' | 'api-error';

/**
 * `status` is null when no response arrived (DNS, refused connection, blocked CORS preflight).
 * "Start the server" advice fits only that case: a local API that answered is running.
 */
export function connectionCause(local: boolean, status: number | null): ConnectionCause {
  if (status === 429) return 'rate-limited';
  if (status === null) return local ? 'local-dev' : 'no-response';
  return 'api-error';
}
