'use client';

import { useRouter } from 'next/navigation';
import type { KnownSource } from '@/lib/agent-events';
import { documentCounts, lineFor, lineLabel } from '@/lib/lines';
import { connectorName } from '@/lib/presentation';
import { REPO_URL } from '@/lib/site';
import { useAsk } from './AskProvider';
import { SearchForm, SearchResults, useDocumentSearch } from './DocumentSearch';
import { Badge, Strip } from './Lines';
import { SignOpening } from './Sign';

const ABOUT: Record<KnownSource, string> = {
  mail: 'Approvals, customer threads and announcements.',
  chat: 'Team channels, one log per channel per day.',
  notes: 'Meeting notes, decisions and postmortems.',
};
const SOURCES = ['mail', 'chat', 'notes'] as const;

/** Its answer is only in the bundled vault, so asking it uses the connector. */
const OBSIDIAN_QUESTION =
  'In personal notes, why was the new Helios date believable when the last one was not?';

const ENV_EXAMPLE = `DEMO_MODE=false
MCP_SERVERS=[{"name":"obsidian","command":"uvx","args":["mcp-obsidian"],"env":{"OBSIDIAN_API_KEY":"your-key"},"source":"notes","allowTools":["obsidian_simple_search"]}]`;

export function SourcesView() {
  const { sources, examples, demo, busy, ask } = useAsk();
  const router = useRouter();
  const [state, search] = useDocumentSearch();

  const counts = documentCounts(sources);
  const total = SOURCES.reduce((sum, source) => sum + counts[source], 0);
  const connectors = typeof sources === 'string' ? [] : sources.connectors;
  const matches = state.status === 'done' ? state.matches : [];

  const questions = [
    ...SOURCES.flatMap((source) => {
      const example = examples.find(
        ({ requiredSources }) => requiredSources.length === 1 && requiredSources[0] === source,
      );
      return example ? [{ line: source, question: example.question }] : [];
    }),
    ...(connectors.some(({ name, sample }) => sample && name === 'obsidian')
      ? [{ line: 'all' as const, question: OBSIDIAN_QUESTION }]
      : []),
  ];

  return (
    <>
      <SignOpening
        title="Read the documents yourself"
        about="Answers are built only from these. Lumen Labs is made up, so you can look at anything."
      >
        <SearchForm label={`Search all ${total} documents`} onSearch={search} />
      </SignOpening>

      <div className="wrap pt-6">
        <section aria-label="What is in here">
          <ul>
            {SOURCES.map((source) => (
              <li
                key={source}
                className="grid items-center gap-x-6 gap-y-1 py-3 md:grid-cols-[210px_minmax(0,1fr)]"
              >
                <div className="flex items-center gap-3">
                  <Badge line={source} />
                  <h2 className="heading text-2xl leading-8 md:text-[28px]">
                    {lineLabel(source, counts[source])}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
                  <div className="max-w-full overflow-hidden">
                    <Strip
                      line={source}
                      count={counts[source]}
                      read={matches.filter((match) => lineFor(match.source) === source).length}
                      pitch={4}
                    />
                  </div>
                  <p className="text-base leading-[23px] text-soft">{ABOUT[source]}</p>
                </div>
              </li>
            ))}
            {connectors.map((connector) => (
              <li
                key={connector.name}
                className="grid items-center gap-x-6 gap-y-1 py-3 md:grid-cols-[210px_minmax(0,1fr)]"
              >
                <div className="flex items-center gap-3">
                  <Badge line="all" />
                  <h2 className="heading text-2xl leading-8 md:text-[28px]">
                    {connectorName(connector.name)}
                  </h2>
                </div>
                <p className="text-base leading-[23px] text-soft">
                  Searched live through a connector.{' '}
                  {connector.sample && 'This one holds a sample of one person’s private notes.'}
                </p>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-base leading-[23px] text-soft">
            Every notch is a document. The tall ones match your search.
          </p>
        </section>

        <div
          className={`mt-10 grid gap-x-[72px] gap-y-12 ${
            state.status === 'idle'
              ? 'lg:grid-cols-2'
              : 'lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]'
          }`}
        >
          {state.status !== 'idle' && <SearchResults state={state} />}
          <div className={state.status === 'idle' ? 'contents' : 'space-y-10'}>
            {!demo && questions.length > 0 && (
              <section aria-labelledby="try">
                <h2 id="try" className="heading mb-2 text-[26px] leading-[30px]">
                  Try one of these
                </h2>
                <ul>
                  {questions.map(({ line, question }) => (
                    <li key={question} className="border-t border-rule">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          ask(question);
                          router.push('/');
                        }}
                        className="flex w-full gap-3 py-2.5 text-left text-lg disabled:text-soft"
                      >
                        <Badge line={line} />
                        <span className="link">{question}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <OwnNotes />
          </div>
        </div>
      </div>
    </>
  );
}

function OwnNotes() {
  return (
    <section aria-labelledby="own" className="min-w-0">
      <h2 id="own" className="heading text-[26px] leading-[30px]">
        Use it on your own notes
      </h2>
      <p className="mt-2 text-soft">
        This public site has no accounts, so anything you connected here would be readable by every
        visitor. Run your own copy and connect Obsidian or another search tool to it.
      </p>
      <details className="mt-1">
        <summary className="w-fit list-none py-2.5 font-bold [&::-webkit-details-marker]:hidden">
          <span className="link">Show the setup steps</span>
        </summary>
        <ol className="list-decimal space-y-3 pt-1 pl-6">
          <li className="pl-1">
            Set it up on your computer by following{' '}
            <a href={`${REPO_URL}#run-it-locally`} className="link font-bold">
              the steps on GitHub
            </a>
            .
          </li>
          <li className="pl-1">
            For Obsidian, install its “Local REST API” plugin and{' '}
            <a href="https://docs.astral.sh/uv/" className="link font-bold">
              uv
            </a>
            . Copy the key from the plugin’s settings into the <code>.env</code> file:
            <pre
              tabIndex={0}
              aria-label="Example settings"
              className="mt-2 overflow-x-auto bg-tint p-4 text-base leading-6"
            >
              <code>{ENV_EXAMPLE}</code>
            </pre>
          </li>
          <li className="pl-1">Restart the server. Your connector shows up in the list above.</li>
        </ol>
        <p className="mt-3 text-soft">
          It works with MCP servers whose search tool needs nothing more than a search phrase. Only
          the tools you name in <code>allowTools</code> can be used, so name search tools and leave
          out anything that writes or deletes.
        </p>
      </details>
    </section>
  );
}
