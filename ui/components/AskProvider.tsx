'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ApiError,
  askStream,
  fetchDemoRuns,
  fetchExamples,
  fetchSources,
  type DemoRun,
  type ExampleQuestion,
  type SourcesResponse,
} from '@/lib/api';
import { applyEvent, emptyRun, startRun, type RunView } from '@/lib/run-state';
import { clearStoredSession, readStoredSession, storeSession } from '@/lib/session';

/** A warm server answers in milliseconds; past this, it is waking from sleep. */
const COLD_START_HINT_MS = 3000;

interface AskState {
  question: string;
  setQuestion: (question: string) => void;
  /** Opened with `?demo=1`: only recorded answers, no model calls. */
  demo: boolean;
  leaveDemo: () => void;
  view: RunView;
  busy: boolean;
  elapsedMs: number;
  waking: boolean;
  connectionError: ConnectionFailure | null;
  examples: ExampleQuestion[];
  demoRuns: DemoRun[];
  sources: SourcesResponse | 'loading' | 'failed';
  followUp: boolean;
  ask: (question: string, replay?: boolean) => void;
  stop: () => void;
  newConversation: () => void;
}

const AskContext = createContext<AskState | null>(null);

export function useAsk(): AskState {
  const state = useContext(AskContext);
  if (!state) throw new Error('useAsk needs an AskProvider above it.');
  return state;
}

/** Lives in the layout, so an answer (or a run in progress) survives a visit to another page. */
export function AskProvider({ children }: { children: ReactNode }) {
  const [question, setQuestion] = useState('');
  const [demo, setDemo] = useState(false);
  const [view, setView] = useState<RunView>(emptyRun);
  const [connectionError, setConnectionError] = useState<ConnectionFailure | null>(null);
  // Set only once the first fetch is slow enough that the API is probably waking up.
  const [waking, setWaking] = useState(false);
  const [examples, setExamples] = useState<ExampleQuestion[]>([]);
  const [sources, setSources] = useState<SourcesResponse | 'loading' | 'failed'>('loading');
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

  // Separate from the fetch above: without this list the rest of the app still works.
  useEffect(() => {
    const controller = new AbortController();
    fetchSources(controller.signal)
      .then(setSources)
      .catch((error: unknown) => {
        if (!isAbort(error)) setSources('failed');
      });
    return () => controller.abort();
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

  const leaveDemo = useCallback(() => {
    setDemo(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('demo');
    window.history.replaceState(null, '', url);
  }, []);

  const newConversation = useCallback(() => {
    abortRef.current?.abort();
    setView(emptyRun);
    setQuestion('');
    setSessionId(null);
    setTurn(0);
    setConnectionError(null);
    clearStoredSession();
  }, []);

  return (
    <AskContext.Provider
      value={{
        question,
        setQuestion,
        demo,
        leaveDemo,
        view,
        busy,
        elapsedMs,
        waking,
        connectionError,
        examples,
        demoRuns,
        sources,
        followUp: sessionId !== null && !demo && view.status !== 'idle',
        ask,
        stop,
        newConversation,
      }}
    >
      {children}
    </AskContext.Provider>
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
