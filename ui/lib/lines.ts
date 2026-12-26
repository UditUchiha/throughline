import type { SourcesResponse } from './api';
import { KNOWN_SOURCES, type KnownSource } from './agent-events';

/** Each source is a line with its own colour; `all` is a search of every one, or a connector. */
export type Line = KnownSource | 'all';

export function lineFor(source: string | null | undefined): Line {
  return KNOWN_SOURCES.find((known) => known === source) ?? 'all';
}

/** How many documents ship with the site, for while the API that counts them is asleep. */
export const CORPUS_SIZE: Record<KnownSource, number> = { mail: 83, chat: 48, notes: 41 };

export function documentCounts(
  sources: SourcesResponse | 'loading' | 'failed',
): Record<KnownSource, number> {
  if (typeof sources === 'string') return CORPUS_SIZE;
  const counts = { mail: 0, chat: 0, notes: 0 };
  for (const { source, documents } of sources.sources) {
    const line = lineFor(source);
    if (line !== 'all') counts[line] += documents;
  }
  return counts;
}

export function lineLabel(line: KnownSource, count: number): string {
  const [one, many] = {
    mail: ['email', 'emails'],
    chat: ['chat', 'chats'],
    notes: ['note', 'notes'],
  }[line];
  return `${count} ${count === 1 ? one : many}`;
}
