import type { SourcesResponse } from './api';
import { listWords } from './narrate';
import { connectorName } from './presentation';

const NOUNS: Record<string, [string, string]> = {
  mail: ['email', 'emails'],
  chat: ['chat log', 'chat logs'],
  notes: ['note', 'notes'],
};

export function countLabel(source: string, documents: number): string {
  const [one, many] = NOUNS[source] ?? ['document', 'documents'];
  return `${documents} ${documents === 1 ? one : many}`;
}

export function sourcesSentence(sources: SourcesResponse | 'loading' | 'failed'): string {
  if (typeof sources === 'string') return 'It can search email, chat and notes.';
  const parts = [
    ...sources.sources.map((entry) => countLabel(entry.source, entry.documents)),
    ...sources.connectors.map((connector) => `the ${connectorName(connector.name)} connector`),
  ];
  return parts.length > 0 ? `It can search ${listWords(parts)}.` : 'No sources are connected.';
}
