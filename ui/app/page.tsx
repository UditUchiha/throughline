'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  API_URL,
  ApiError,
  askStream,
  fetchDemoRuns,
  fetchExamples,
  type DemoRun,
  type ExampleQuestion,
} from '@/lib/api';
import { applyEvent, emptyRun, startRun, type RunView } from '@/lib/run-state';
import { clearStoredSession, readStoredSession, storeSession } from '@/lib/session';
import { AskForm } from '@/components/AskForm';
import { ConnectionNotice, RunFailedNotice, WakingNotice } from '@/components/Notice';
import { Result } from '@/components/Result';
import { Featured, Suggestions } from '@/components/Suggestions';

const REPO_URL = 'https://github.com/UditUchiha/throughline';

/** A warm server answers in milliseconds; past this, it is waking from sleep. */
const COLD_START_HINT_MS = 3000;

export default function Page() {
  const [question, setQuestion] = useState('');
  const [demo, setDemo] = useState(false);
  const [view, setView] = useState<RunView>(emptyRun);
  const [connectionError, setConnectionError] = useState<ConnectionFailure | null>(null);
  // Set only once the first fetch is slow enough that the API is probably waking up.
  const [waking, setWaking] = useState(false);
  const [examples, setExamples] = useState<ExampleQuestion[]>([]);
  const [demoRuns, setDemoRuns] = useState<DemoRun[]>([]);
  const [nowMs, setNowMs] = useState(0);
  // Only the server mints a session (on run_started); sessionStorage keeps it across a refresh.
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const busy = view.status === 'streaming';

  // `?demo=1` preselects replay. Read after mount: the page is prerendered without a
  // query string, so a useState initializer would mismatch on hydration.
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('demo');
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    if (requested === '1' || requested === 'true') setDemo(true);
  }, []);

  // Restores the conversation, not the run, after a refresh; read after mount for the same reason.
  useEffect(() => {
    const stored = readStoredSession();
    if (!stored) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    setSessionId(stored.sessionId);
    setTurn(stored.turn);
  }, []);

  // An effect, not the setTurn updater, because React may run updaters twice. Skipped
  // without a session so newConversation's clearStoredSession is not undone.
  useEffect(() => {
    if (!sessionId) return;
    storeSession({ sessionId, turn });
  }, [sessionId, turn]);

  useEffect(() => {
    const controller = new AbortController();

    // This fetch also wakes a sleeping free-tier instance; the notice shows only if it is slow.
    const wakingTimer = setTimeout(() => setWaking(true), COLD_START_HINT_MS);
    const settle = () => {
      clearTimeout(wakingTimer);
      setWaking(false);
    };

    Promise.all([fetchExamples(controller.signal), fetchDemoRuns(controller.signal)])
      .then(([loadedExamples, loadedDemoRuns]) => {
        settle();
        setExamples(loadedExamples);
        setDemoRuns(loadedDemoRuns);
        setConnectionError(null);
      })
      .catch((error: unknown) => {
        settle();
        // An aborted fetch is this effect being cleaned up, not a failure — the
        // one rejection that must never surface as an error to the visitor.
        if (isAbort(error)) return;
        setConnectionError(describeConnectionFailure(error));
      });

    return () => {
      clearTimeout(wakingTimer);
      controller.abort();
    };
  }, []);

  // Wall-clock, because the stalls worth seeing are between events. The origin lives on the
  // run, since `busy` stays true when one streaming run replaces another.
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setNowMs(Date.now()), 100);
    return () => clearInterval(timer);
  }, [busy]);

  const elapsedMs = view.startedAtMs === null ? 0 : Math.max(nowMs - view.startedAtMs, 0);

  // Any in-flight run is abandoned when the tab goes away, so a closed tab stops
  // costing model calls the moment the server sees the socket close.
  useEffect(() => () => abortRef.current?.abort(), []);

  const ask = useCallback(
    (asked: string, replay = demo) => {
      const trimmed = asked.trim();
      if (trimmed.length < 3) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setConnectionError(null);
      setView(startRun(trimmed, sessionId));

      void (async () => {
        try {
          for await (const event of askStream(trimmed, {
            demo: replay,
            sessionId: replay ? undefined : (sessionId ?? undefined),
            signal: controller.signal,
          })) {
            // Abort can leave already-decoded events in flight; drop them so Stop is final.
            if (controller.signal.aborted) return;
            // Adopting the server's id makes the next question a follow-up. Replays carry a
            // recorded session this server never saw, so only a live run adopts one.
            if (event.type === 'run_started' && event.sessionId && !replay) {
              const started = event.sessionId;
              setSessionId(started);
              // From the previous count, so overlapping questions still number correctly.
              setTurn((count) => (started === sessionId ? count + 1 : 1));
            }
            setView((current) => applyEvent(current, event));
          }
          if (controller.signal.aborted) return;
          // A stream that ends without `run_finished` or `run_failed` was cut
          // short — mid-run the panels would otherwise sit "streaming" forever.
          setView((current) =>
            current.status === 'streaming'
              ? { ...current, status: 'failed', error: 'The event stream ended unexpectedly.' }
              : current,
          );
        } catch (error: unknown) {
          if (isAbort(error) || controller.signal.aborted) return;
          setConnectionError(describeConnectionFailure(error));
          setView((current) => ({ ...current, status: 'failed' }));
        }
      })();
    },
    [demo, sessionId],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
    setView((current) =>
      current.status === 'streaming'
        ? { ...current, status: 'failed', error: 'Stopped.' }
        : current,
    );
  }, []);

  const handleDemoChange = useCallback((next: boolean) => {
    setDemo(next);
    const url = new URL(window.location.href);
    if (next) url.searchParams.set('demo', '1');
    else url.searchParams.delete('demo');
    window.history.replaceState(null, '', url);
  }, []);

  const idle = view.status === 'idle';

  const askQuestion = (picked: string, replay: boolean) => {
    setQuestion('');
    if (replay !== demo) handleDemoChange(replay);
    ask(picked, replay);
  };

  const newConversation = () => {
    abortRef.current?.abort();
    setView(emptyRun);
    setQuestion('');
    setSessionId(null);
    setTurn(0);
    clearStoredSession();
  };

  const askForm = (
    <AskForm
      value={question}
      onChange={setQuestion}
      onSubmit={() => {
        ask(question);
        setQuestion('');
      }}
      onStop={stop}
      busy={busy}
      replay={demo}
      onReplayChange={handleDemoChange}
      followUp={sessionId !== null && !demo && !idle}
      asked={!idle}
    />
  );

  const notices =
    (waking && !connectionError) || connectionError || view.error ? (
      <div className="mt-4 max-w-[62ch] space-y-2">
        {waking && !connectionError && <WakingNotice apiUrl={API_URL} />}
        {connectionError && (
          <ConnectionNotice
            apiUrl={API_URL}
            status={connectionError.status}
            message={connectionError.message}
          />
        )}
        {view.error && !connectionError && <RunFailedNotice error={view.error} replay={demo} />}
      </div>
    ) : null;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-5 sm:px-8">
      <header className="flex items-baseline justify-between gap-6 py-6">
        <button
          type="button"
          onClick={newConversation}
          className="font-serif text-2xl font-semibold tracking-tight text-ink"
        >
          throughline
        </button>
        <a
          href={REPO_URL}
          className="text-sm font-semibold text-annotation underline-offset-4 hover:underline"
        >
          How it works
        </a>
      </header>

      <main className="flex-1 pb-24">
        {idle ? (
          <>
            <div className="mt-10 max-w-[62ch] sm:mt-16">
              <h1 className="font-serif text-4xl leading-[1.1] text-balance text-ink sm:text-5xl">
                Answers from a company’s email, chat and notes, with the sentence behind every
                claim.
              </h1>
              <p className="mt-5 text-lg leading-relaxed text-graphite">
                Lumen Labs is a made-up company with 172 documents. Ask it something whose answer is
                spread across several of them. The question is split into searches, the results are
                checked for gaps, and each part of the answer links to the passage it came from.
              </p>
              <div className="mt-10">{askForm}</div>
            </div>
            {notices}
            <div className="mt-16">
              <Featured demoRuns={demoRuns} replay={demo} disabled={busy} onAsk={askQuestion} />
            </div>
            <div className="mt-16 max-w-[62ch]">
              <Suggestions
                examples={examples}
                demoRuns={demoRuns}
                replay={demo}
                disabled={busy}
                onAsk={askQuestion}
              />
            </div>
          </>
        ) : (
          <>
            {notices}
            <Result view={view} elapsedMs={elapsedMs} onNewConversation={newConversation} />
            <div className="mt-16 max-w-[62ch]">{askForm}</div>
          </>
        )}
      </main>

      <footer className="border-t border-rule py-6 text-sm text-graphite">
        Lumen Labs, its people and its documents are invented. The answers are not edited.{' '}
        <a
          href={REPO_URL}
          className="font-semibold text-annotation underline-offset-4 hover:underline"
        >
          Source code
        </a>
      </footer>
    </div>
  );
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** `status` is null when no response arrived at all, otherwise what the API returned. */
interface ConnectionFailure {
  message: string;
  status: number | null;
}

function describeConnectionFailure(error: unknown): ConnectionFailure {
  if (error instanceof ApiError) return { message: error.message, status: error.status };

  if (error instanceof TypeError) {
    // `fetch` reports every network-layer failure — DNS, refused connection, a
    // CORS preflight the browser blocked — as an opaque TypeError, and none of
    // them carries a status: there was no response to have one.
    return {
      message: `${error.message} (the API may be down, or blocking this origin)`,
      status: null,
    };
  }
  return { message: error instanceof Error ? error.message : String(error), status: null };
}
