'use client';

import { useEffect, useRef, useState } from 'react';
import { ApiError, searchDocuments, type DocumentMatch } from '@/lib/api';
import { UncitedSource } from './SourceNote';

type SearchState =
  | { status: 'idle' | 'searching' }
  | { status: 'failed'; message: string }
  | { status: 'done'; query: string; matches: DocumentMatch[] };

/** Lets a visitor check the documents themselves, without the agent in between. */
export function DocumentSearch() {
  const [query, setQuery] = useState('');
  const [state, setState] = useState<SearchState>({ status: 'idle' });
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const search = async () => {
    const asked = query.trim();
    if (!asked) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ status: 'searching' });
    try {
      const matches = await searchDocuments(asked, controller.signal);
      setState({ status: 'done', query: asked, matches });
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

  return (
    <section aria-labelledby="look-heading" className="mt-16 max-w-[70ch]">
      <h2 id="look-heading" className="font-serif text-2xl text-ink">
        Look through the documents
      </h2>
      <p className="mt-3 leading-relaxed text-graphite">
        Search the email, chat and notes yourself. This finds passages; it doesn’t write an answer.
      </p>
      <form
        role="search"
        className="mt-4 flex gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <label htmlFor="document-query" className="sr-only">
          Search the documents
        </label>
        <input
          id="document-query"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Try “pricing decision”"
          className="h-11 min-w-0 flex-1 rounded-lg border border-graphite bg-sheet px-4 text-ink placeholder:text-graphite"
        />
        <button
          type="submit"
          disabled={!query.trim()}
          className="h-11 shrink-0 rounded-lg border border-ink px-5 text-sm font-semibold text-ink hover:bg-ink hover:text-paper disabled:opacity-40"
        >
          Search
        </button>
      </form>

      <div aria-live="polite">
        {state.status === 'searching' && <p className="mt-4 text-graphite">Searching…</p>}
        {state.status === 'failed' && (
          <p className="mt-4 border-l-2 border-alert pl-3 text-ink">{state.message}</p>
        )}
        {state.status === 'done' && (
          <p className="mt-4 text-graphite">
            {state.matches.length > 0
              ? `Closest matches for “${state.query}”. Select one to read all of it.`
              : `Nothing matches “${state.query}”.`}
          </p>
        )}
      </div>
      {state.status === 'done' && (
        <ul className="mt-2 divide-y divide-rule">
          {state.matches.map((match) => (
            <UncitedSource
              key={match.chunkId}
              evidence={{
                evidenceId: String(match.chunkId),
                docId: match.docId,
                source: match.source,
                title: match.articleTitle,
                text: match.text,
                distance: match.distance,
                retrievedBy: 'search',
                tool: 'all_sources_search',
              }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
