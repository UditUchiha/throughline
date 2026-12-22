'use client';

import { useRouter } from 'next/navigation';
import { countLabel } from '@/lib/sources';
import { connectorName } from '@/lib/presentation';
import { REPO_URL } from '@/lib/site';
import { useAsk } from './AskProvider';
import { DocumentSearch } from './DocumentSearch';

const ABOUT: Record<string, { name: string; about: string }> = {
  mail: { name: 'Email', about: 'Approvals, customer threads and announcements.' },
  chat: { name: 'Chat', about: 'Team channels, one log per channel per day.' },
  notes: { name: 'Notes', about: 'Meeting notes, decisions and postmortems.' },
};

/** Its answer is only in the bundled vault, so asking it uses the connector. */
const OBSIDIAN_QUESTION =
  'In personal notes, why was the new Helios date believable when the last one was not?';

const ENV_EXAMPLE = `DEMO_MODE=false
MCP_SERVERS=[{"name":"obsidian","command":"uvx","args":["mcp-obsidian"],"env":{"OBSIDIAN_API_KEY":"your-key"},"source":"notes","allowTools":["obsidian_simple_search"]}]`;

export function SourcesView() {
  const { sources, examples, demo, busy, ask } = useAsk();
  const router = useRouter();

  const tryIt = (question: string) => {
    ask(question, false);
    router.push('/');
  };
  const exampleFor = (source: string) =>
    examples.find(
      (example) => example.requiredSources.length === 1 && example.requiredSources[0] === source,
    )?.question;

  return (
    <div className="mt-6 sm:mt-10">
      <h1 className="font-serif text-4xl leading-[1.1] text-ink sm:text-5xl">Sources</h1>
      <p className="mt-4 max-w-[62ch] text-lg leading-relaxed text-graphite">
        Answers come from these places. Each question is searched in the ones that fit it. The
        documents belong to Lumen Labs, a made-up company, so you can look at anything.
      </p>

      {sources === 'loading' && <p className="mt-8 text-graphite">Loading the sources…</p>}
      {sources === 'failed' && (
        <p role="alert" className="mt-8 border-l-2 border-alert pl-3 text-ink">
          Couldn’t load the list of sources. The server may be waking up, so try again in a minute.
        </p>
      )}
      {typeof sources !== 'string' && (
        <ul className="mt-8 border-b border-rule">
          {sources.sources.map((entry) => (
            <SourceRow
              key={entry.source}
              name={ABOUT[entry.source]?.name ?? entry.source}
              detail={countLabel(entry.source, entry.documents)}
              about={ABOUT[entry.source]?.about}
              question={demo ? undefined : exampleFor(entry.source)}
              disabled={busy}
              onTry={tryIt}
            />
          ))}
          {sources.connectors.map((connector) => (
            <SourceRow
              key={connector.name}
              name={connectorName(connector.name)}
              detail="Connector, searched live"
              about={
                connector.sample
                  ? 'One person’s private notes, reached through a connector. This one is a sample vault.'
                  : 'Reached through a connector you configured.'
              }
              question={
                !demo && connector.sample && connector.name === 'obsidian'
                  ? OBSIDIAN_QUESTION
                  : undefined
              }
              disabled={busy}
              onTry={tryIt}
            />
          ))}
        </ul>
      )}

      <DocumentSearch />

      <section aria-labelledby="connect-heading" className="mt-16 max-w-[70ch]">
        <h2 id="connect-heading" className="font-serif text-2xl text-ink">
          Connect your own
        </h2>
        <p className="mt-3 leading-relaxed text-graphite">
          This public site has no accounts, so anything you connected here would be readable by
          every visitor. To search your own notes, run your own copy. It works with MCP servers
          whose search tool needs nothing more than a search phrase.
        </p>
        <ol className="mt-5 list-decimal space-y-4 pl-6 leading-relaxed text-ink marker:text-graphite">
          <li className="pl-1">
            Set it up on your computer by following{' '}
            <a
              href={`${REPO_URL}#run-it-locally`}
              className="font-semibold text-annotation underline-offset-4 hover:underline"
            >
              the setup steps on GitHub
            </a>
            .
          </li>
          <li className="pl-1">
            For Obsidian, install its “Local REST API” plugin and{' '}
            <a
              href="https://docs.astral.sh/uv/"
              className="font-semibold text-annotation underline-offset-4 hover:underline"
            >
              uv
            </a>
            . Copy the key from the plugin’s settings into the <code>.env</code> file:
            <pre
              tabIndex={0}
              aria-label="Example settings"
              className="mt-2 overflow-x-auto rounded-lg border border-rule bg-sheet p-4 text-sm leading-relaxed"
            >
              <code>{ENV_EXAMPLE}</code>
            </pre>
          </li>
          <li className="pl-1">Restart the server. Your connector shows up in the list above.</li>
        </ol>
        <p className="mt-5 leading-relaxed text-graphite">
          Only the tools you name in <code>allowTools</code> can be used, so name search tools and
          leave out anything that writes or deletes.
        </p>
      </section>
    </div>
  );
}

function SourceRow({
  name,
  detail,
  about,
  question,
  disabled,
  onTry,
}: {
  name: string;
  detail: string;
  about?: string;
  question?: string;
  disabled: boolean;
  onTry: (question: string) => void;
}) {
  return (
    <li className="grid gap-x-10 gap-y-3 border-t border-rule py-5 md:grid-cols-2">
      <div>
        <h2 className="text-lg font-semibold text-ink">
          {name} <span className="ml-1 text-sm font-normal text-graphite">{detail}</span>
        </h2>
        {about && <p className="mt-1 text-graphite">{about}</p>}
      </div>
      {question && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onTry(question)}
          className="group text-left disabled:opacity-50"
        >
          <span className="block text-sm font-semibold text-annotation group-hover:underline">
            Ask this
          </span>
          <span className="font-serif text-lg leading-snug text-ink">{question}</span>
        </button>
      )}
    </li>
  );
}
