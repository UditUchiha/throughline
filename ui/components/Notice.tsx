import { connectionCause } from '@/lib/presentation';

function Line({ tone, children }: { tone: 'quiet' | 'alert'; children: React.ReactNode }) {
  return (
    <p
      role={tone === 'alert' ? 'alert' : 'status'}
      className={`border-l-2 pl-3 text-sm leading-relaxed ${
        tone === 'alert' ? 'border-alert text-ink' : 'border-rule text-graphite'
      }`}
    >
      {children}
    </p>
  );
}

function isLocalApi(apiUrl: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|$|\/)/.test(apiUrl);
}

export function WakingNotice({ apiUrl }: { apiUrl: string }) {
  return (
    <Line tone="quiet">
      <span className="working">●</span>{' '}
      {isLocalApi(apiUrl)
        ? 'Waiting for the local API to answer.'
        : 'Starting the server. It sleeps after 15 quiet minutes, and waking it takes up to a minute.'}
    </Line>
  );
}

export function ConnectionNotice({
  apiUrl,
  status,
  message,
}: {
  apiUrl: string;
  status: number | null;
  message: string;
}) {
  const cause = connectionCause(isLocalApi(apiUrl), status);
  if (cause === 'local-dev') {
    return (
      <Line tone="alert">
        Can’t reach the API at {apiUrl}. Start it with <code>pnpm start:dev</code> in the repository
        root.
      </Line>
    );
  }
  if (cause === 'rate-limited') {
    return (
      <Line tone="alert">
        That’s the limit for live answers: 5 questions every 10 minutes. Recorded answers still
        work. Turn on replay to see them.
      </Line>
    );
  }
  if (cause === 'no-response') {
    return (
      <Line tone="alert">
        Can’t reach the server. Try again in a minute, or turn on replay to see recorded answers.
      </Line>
    );
  }
  return (
    <Line tone="alert">
      The server returned an error ({status}): {message}
    </Line>
  );
}

export function RunFailedNotice({ error, replay }: { error: string; replay: boolean }) {
  if (error === 'Stopped.') return <Line tone="quiet">Stopped.</Line>;
  return (
    <Line tone="alert">
      This answer failed: {error}{' '}
      {replay
        ? ''
        : 'Live answers run on a free model quota that sometimes runs out. Turn on replay to see recorded answers.'}
    </Line>
  );
}
