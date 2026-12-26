'use client';

import { useEffect, useRef, useState } from 'react';
import { ApiError, searchDocuments, type DocumentMatch } from '@/lib/api';
import type { Evidence } from '@/lib/agent-events';
import { lineFor } from '@/lib/lines';
import { displayTitle } from '@/lib/passage';
import { numberWord } from '@/lib/run-steps';
import { FIELD, FIELD_BOX, FIELD_BUTTON } from './AskForm';
import { Badge, placeOf } from './Lines';
import { Passage } from './Passage';

export type DocumentSearchState =
  | { status: 'idle' | 'searching' }
  | { status: 'failed'; message: string }
  | { status: 'done'; query: string; matches: Evidence[] };

/** Lets a visitor check the documents themselves, without the agent in between. */
export function useDocumentSearch(): [DocumentSearchState, (query: string) => void] {
  const [state, setState] = useState<DocumentSearchState>({ status: 'idle' });
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const search = async (query: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ status: 'searching' });
    try {
      const matches = await searchDocuments(query, controller.signal);
      setState({ status: 'done', query, matches: matches.map(toEvidence) });
    } catch (error: unknown) {
      if (controller.signal.aborted) return;
      setState({
        status: 'failed',
        message:
          error instanceof ApiError && error.status === 429
            ? 'That’s the limit for searches: 30 every 10 minutes.'
            : 'The search didn’t work. Try again in a minute.',
      });
    }
  };
  return [state, (query) => void search(query)];
}

function toEvidence(match: DocumentMatch): Evidence {
  return {
    evidenceId: String(match.chunkId),
    docId: match.docId,
    source: match.source,
    title: match.articleTitle,
    text: match.text,
    distance: match.distance,
    retrievedBy: 'search',
    tool: 'all_sources_search',
  };
}

export function SearchForm({
  label,
  onSearch,
}: {
  label: string;
  onSearch: (query: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        const query = input.current?.value.trim();
        if (query) onSearch(query);
        else input.current?.focus();
      }}
    >
      <label htmlFor="document-query" className="mb-2 block text-lg leading-6 font-bold">
        {label}
      </label>
      <div className={FIELD_BOX}>
        <input id="document-query" ref={input} type="search" className={FIELD} />
        <button type="submit" className={FIELD_BUTTON}>
          <span className="text-on-ink">Search</span>
        </button>
      </div>
    </form>
  );
}

export function SearchResults({ state }: { state: DocumentSearchState }) {
  const matches = state.status === 'done' ? state.matches : [];
  return (
    <section aria-label="Results">
      <p role="status" className="heading mb-2 text-2xl leading-8 md:text-[28px]">
        {state.status === 'searching' && 'Searching…'}
        {state.status === 'failed' && state.message}
        {state.status === 'done' &&
          (matches.length === 0
            ? `Nothing matches “${state.query}”`
            : `The ${matches.length === 1 ? 'closest document' : `${numberWord(matches.length)} closest matches`} for “${state.query}”`)}
      </p>
      <ol>
        {matches.map((match) => (
          <li key={match.evidenceId} className="border-t border-rule pt-4 pb-1.5">
            <h3 className="mb-2 flex gap-3 text-lg font-bold">
              <Badge line={lineFor(match.source)} label={placeOf(match)} />
              {displayTitle(match.title)}
            </h3>
            <div className="max-w-[66ch] md:pl-[38px]">
              <Passage
                evidence={match}
                claim={state.status === 'done' ? state.query : ''}
                searched
              />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
