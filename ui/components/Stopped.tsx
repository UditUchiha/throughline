'use client';

import { useState, type ReactNode } from 'react';
import { API_URL } from '@/lib/api';
import { sameQuestion } from '@/lib/examples';
import { connectionCause } from '@/lib/presentation';
import { RECORDINGS } from '@/lib/recordings';
import type { RunView } from '@/lib/run-state';
import { AskForm } from './AskForm';
import { useAsk, type ConnectionFailure } from './AskProvider';
import { HowFound } from './HowFound';

export const IS_LOCAL_API = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|$|\/)/.test(API_URL);

/** Why there is no answer, or not yet, and what to do about it. */
export function Stopped({ failure }: { failure: ConnectionFailure | null }) {
  const { view, demo, ask, play, stop, setQuestion } = useAsk();
  const [showRun, setShowRun] = useState(false);
  const recording =
    RECORDINGS.find(({ question }) => !sameQuestion(question, view.question)) ?? RECORDINGS[0];

  const waking = view.status === 'streaming';
  const { title, body, canRetry } = waking ? WAKING : explain(view, failure);
  // Refused before it ran: the question is back in the box, so asking again is the box's job.
  const refused = failure !== null;

  return (
    <section aria-label="What happened">
      <StopLine reached={waking ? null : reached(view)} />
      <div role={waking ? 'status' : 'alert'}>
        <h2 className="heading mt-5 text-[30px] leading-[33px] md:text-[40px] md:leading-[44px]">
          {title}
        </h2>
        <p className="mt-2.5 max-w-[62ch] text-lg leading-7 md:text-[19px] md:leading-[29px]">
          {body}
        </p>
      </div>
      <div className="mt-5 flex flex-wrap gap-3">
        {canRetry && !refused && !demo && (
          <ActionButton solid onClick={() => ask(view.question)}>
            Try again
          </ActionButton>
        )}
        <ActionButton
          solid={refused || waking || demo}
          onClick={() => {
            // Playing takes the place of the question that is waiting, so hand that one back.
            if (waking) setQuestion(view.question);
            play(recording);
          }}
        >
          {waking ? 'Play a recorded answer instead' : 'Play a recorded answer'}
        </ActionButton>
        {waking && <ActionButton onClick={stop}>Stop</ActionButton>}
        {view.toolCalls.length > 0 && !showRun && (
          <ActionButton onClick={() => setShowRun(true)}>See how far it got</ActionButton>
        )}
      </div>
      {showRun && (
        <div className="mt-10">
          <HowFound view={view} />
        </div>
      )}
      {!waking && (
        <div className="mt-8 max-w-[860px]">
          <AskForm label={refused ? 'Your question' : 'Ask something else'} />
        </div>
      )}
    </section>
  );
}

const WAKING = {
  title: IS_LOCAL_API ? 'Waiting for the local API' : 'Waking the server',
  body: IS_LOCAL_API
    ? 'It hasn’t answered yet. Your question goes as soon as it does.'
    : 'It sleeps after 15 quiet minutes and takes up to a minute to start. Your question goes as soon as it’s up. Recorded answers play now, because they come with the page, and your question goes back in the box.',
  canRetry: false,
};

function explain(
  view: RunView,
  failure: ConnectionFailure | null,
): { title: string; body: ReactNode; canRetry: boolean } {
  if (failure) {
    const waiting = 'Your question is saved in the box below.';
    const cause = connectionCause(IS_LOCAL_API, failure.status);
    const told = {
      'rate-limited': {
        title: 'You’ve used your five live questions',
        body: `The site runs on a free model quota, so each visitor gets five questions every ten minutes. ${waiting}`,
      },
      'local-dev': {
        title: 'Can’t reach the API',
        body: (
          <>
            Nothing answered at {API_URL}. Start it with <code>pnpm start:dev</code> in the
            repository root. {waiting}
          </>
        ),
      },
      'no-response': {
        title: 'Can’t reach the server',
        body: `Try again in a minute. ${waiting}`,
      },
      'api-error': {
        title: 'The server refused the question',
        body: `It returned an error (${failure.status}): ${failure.message}. ${waiting}`,
      },
    }[cause];
    return { ...told, canRetry: true };
  }
  if (view.error === 'Stopped.') {
    return {
      title: 'You stopped it',
      body: 'There’s no answer. Trying again uses another live question.',
      canRetry: true,
    };
  }
  const calls = view.toolCalls;
  return {
    title:
      calls.length > 0 && calls.every((call) => call.error)
        ? 'The searches failed, so there’s no answer'
        : 'It failed, so there’s no answer',
    body: `${sentence(view.error ?? 'Something went wrong')} This often means the free model quota is used up for now. Trying again uses another live question.`,
    canRetry: true,
  };
}

function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** How far along the line the question got, in percent. */
function reached(view: RunView): number {
  if (!view.runId) return 9;
  if (view.toolCalls.length === 0) return 25;
  return view.reflections.length === 0 ? 50 : 75;
}

/** The line from question to answer, ending in a buffer. Null means a train is on its way. */
export function StopLine({ reached }: { reached: number | null }) {
  const label =
    reached === null
      ? 'Waiting for the server'
      : reached < 25
        ? 'The question did not leave'
        : reached < 50
          ? 'It stopped before searching'
          : 'It stopped after searching';
  return (
    <div role="img" aria-label={label}>
      <div className="on-all relative h-11">
        <svg
          aria-hidden="true"
          className="absolute inset-x-3 top-0 h-11 w-[calc(100%-1.5rem)] overflow-visible"
        >
          <line x1="0" x2="100%" y1="22" y2="22" className="track ahead" />
          {reached === null ? (
            <line x1="0" x2="100%" y1="22" y2="22" pathLength={100} className="train" />
          ) : (
            <>
              <line x1="0" x2={`${reached}%`} y1="22" y2="22" className="track" />
              <line
                x1={`${reached}%`}
                x2={`${reached}%`}
                y1="6"
                y2="38"
                className="track [stroke-width:8]"
              />
            </>
          )}
        </svg>
        <i className="node top-[10px] left-0" />
        <i className="node top-[10px] right-0 border-idle" />
      </div>
      <div className="flex justify-between text-base leading-[22px]">
        <span className="font-semibold">Asked</span>
        <span className="text-soft">Answer</span>
      </div>
    </div>
  );
}

function ActionButton({
  solid = false,
  onClick,
  children,
}: {
  solid?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-12 border-3 border-ink px-5 font-bold ${solid ? 'bg-ink text-on-ink' : ''}`}
    >
      {children}
    </button>
  );
}
