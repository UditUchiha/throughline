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
  fetchExamples,
  fetchSources,
  type ExampleQuestion,
  type SourcesResponse,
} from '@/lib/api';
import type { EmittedAgentEvent } from '@/lib/agent-events';
import { rememberRun } from '@/lib/history';
import { playRecording, RECORDINGS, type Recording } from '@/lib/recordings';
import { applyEvent, emptyRun, startRun, type RunView } from '@/lib/run-state';

/** A warm server answers in milliseconds; past this, it is waking from sleep. */
const COLD_START_HINT_MS = 3000;

/** Together about a minute, which is how long the free host takes to wake. */
const LOAD_ATTEMPTS = 12;
const LOAD_RETRY_MS = 5000;

interface AskState {
  question: string;
  setQuestion: (question: string) => void;
  /** Opened with `?demo=1`: only recorded answers, no model calls. */
  demo: boolean;
  leaveDemo: () => void;
  view: RunView;
  busy: boolean;
  waking: boolean;
  connectionError: ConnectionFailure | null;
  examples: ExampleQuestion[];
  sources: SourcesResponse | 'loading' | 'failed';
  followUp: boolean;
  ask: (question: string) => void;
  play: (recording: Recording) => void;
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
  // Only the server mints a session, on run_started.
  const [sessionId, setSessionId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const busy = view.status === 'streaming';
  // Only a conversation the visitor can see: a recording is not part of the live session.
  const followUp = sessionId !== null && !demo && view.status !== 'idle' && view.replay === null;

  // `?demo=1` preselects replay. Read after mount: the page is prerendered without a
  // query string, so a useState initializer would mismatch on hydration.
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('demo');
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    if (requested === '1' || requested === 'true') setDemo(true);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    // This fetch also wakes a sleeping free-tier instance; the notice shows only if it is slow.
    const wakingTimer = setTimeout(() => setWaking(true), COLD_START_HINT_MS);
    const settle = () => {
      clearTimeout(wakingTimer);
      setWaking(false);
    };
    let shown: ConnectionFailure | null = null;

    void loadWithRetry(
      () => fetchExamples(controller.signal),
      controller.signal,
      (error) => {
        settle();
        shown = describeConnectionFailure(error);
        setConnectionError(shown);
      },
    ).then((loaded) => {
      if (!loaded) return;
      settle();
      setExamples(loaded);
      // Clears only this effect's own notice, never one a question raised meanwhile.
      setConnectionError((current) => (current === shown ? null : current));
    });

    return () => {
      clearTimeout(wakingTimer);
      controller.abort();
    };
  }, []);

  // Separate from the fetch above: without this list the rest of the app still works.
  useEffect(() => {
    const controller = new AbortController();
    void loadWithRetry(
      () => fetchSources(controller.signal),
      controller.signal,
      () => setSources('failed'),
    ).then((loaded) => {
      if (loaded) setSources(loaded);
    });
    return () => controller.abort();
  }, []);

  // Any in-flight run is abandoned when the tab goes away, so a closed tab stops
  // costing model calls the moment the server sees the socket close.
  useEffect(() => () => abortRef.current?.abort(), []);

  const start = useCallback(
    (asked: string, recording: Recording | null) => {
      const trimmed = asked.trim();
      if (trimmed.length < 3) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setConnectionError(null);
      setView(startRun(trimmed));

      void (async () => {
        try {
          const events = recording
            ? playRecording(recording.slug, 'requested', controller.signal)
            : askLive(trimmed, followUp ? sessionId : null, controller.signal);
          for await (const event of events) {
            // Abort can leave already-decoded events in flight; drop them so Stop is final.
            if (controller.signal.aborted) return;
            // Adopting the server's id makes the next question a follow-up. Replays carry a
            // recorded session this server never saw, so only a live run adopts one.
            if (event.type === 'run_started' && event.sessionId && !recording) {
              setSessionId(event.sessionId);
              rememberRun({ runId: event.runId, question: trimmed, askedAt: event.ts });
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
          // Refused before it ran: hand the question back, unless another is being typed.
          if (!recording) setQuestion((current) => current || trimmed);
        }
      })();
    },
    [sessionId, followUp],
  );
  const ask = useCallback((asked: string) => start(asked, null), [start]);
  const play = useCallback((recording: Recording) => start(recording.question, recording), [start]);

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
    setConnectionError(null);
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
        waking,
        connectionError,
        examples,
        sources,
        followUp,
        ask,
        play,
        stop,
        newConversation,
      }}
    >
      {children}
    </AskContext.Provider>
  );
}

/** Out of quota, the API answers with a recording. The copy here kept its real timestamps. */
async function* askLive(
  question: string,
  sessionId: string | null,
  signal: AbortSignal,
): AsyncGenerator<EmittedAgentEvent> {
  for await (const event of askStream(question, { sessionId: sessionId ?? undefined, signal })) {
    if (event.type === 'run_replayed' && RECORDINGS.some(({ slug }) => slug === event.slug)) {
      yield* playRecording(event.slug, event.reason, signal);
      return;
    }
    yield event;
  }
}

/** Keeps trying while a sleeping host wakes. Undefined when cancelled or out of attempts. */
async function loadWithRetry<T>(
  load: () => Promise<T>,
  signal: AbortSignal,
  onFailure: (error: unknown) => void,
): Promise<T | undefined> {
  for (let attempt = 0; attempt < LOAD_ATTEMPTS && !signal.aborted; attempt++) {
    try {
      return await load();
    } catch (error) {
      // Aborted means the effect was cleaned up, which is not a failure to show.
      if (signal.aborted) return undefined;
      onFailure(error);
    }
    await new Promise((resolve) => setTimeout(resolve, LOAD_RETRY_MS));
  }
  return undefined;
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** `status` is null when no response arrived at all, otherwise what the API returned. */
export interface ConnectionFailure {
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
