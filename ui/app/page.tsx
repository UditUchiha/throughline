'use client';

import { AskForm } from '@/components/AskForm';
import { useAsk } from '@/components/AskProvider';
import { QuestionKinds } from '@/components/QuestionKinds';
import { RecordedBoard } from '@/components/RecordedBoard';
import { Result } from '@/components/Result';
import { SignOpening } from '@/components/Sign';
import { StartFigure } from '@/components/StartFigure';
import { IS_LOCAL_API, Stopped } from '@/components/Stopped';
import { RECORDINGS } from '@/lib/recordings';

export default function AskPage() {
  const { view, waking, connectionError, followUp, stop, ask, play, newConversation } = useAsk();

  if (view.status === 'idle') {
    return (
      <>
        <SignOpening
          large
          title="Follow every answer back to the words it came from"
          about="throughline searches a made-up company’s email, chat and notes, then writes an answer. Pick any claim and it shows you the sentence behind it."
        >
          <div>
            <AskForm label="Ask about Lumen Labs" />
            <p role="status" className="text-base leading-[23px] font-bold">
              {serverNews(waking, connectionError !== null)}
            </p>
          </div>
        </SignOpening>
        <div className="wrap mt-9">
          <StartFigure />
          <div className="mt-13">
            <RecordedBoard title="Recorded answers" />
          </div>
          <QuestionKinds />
        </div>
      </>
    );
  }

  const answered = view.answer !== null || view.streamedText !== '';
  // Until the first event, a slow start is the server waking up.
  const asleep = waking && view.status === 'streaming' && view.runId === null;
  const stopped = asleep || (view.status === 'failed' && !answered);
  const recording = RECORDINGS.find(({ slug }) => slug === view.replay?.slug);

  return (
    <>
      {/* Keyed per run, so an open source or a chosen tab does not leak into the next. */}
      <Result
        key={view.startedAtMs}
        view={view}
        stopped={stopped && <Stopped failure={connectionError} />}
        onStop={stop}
        actions={
          <>
            {recording && (
              <button
                type="button"
                onClick={() => play(recording)}
                className="link min-h-11 font-bold"
              >
                Play it again
              </button>
            )}
            {followUp && (
              <button type="button" onClick={newConversation} className="link min-h-11 font-bold">
                Start a new conversation
              </button>
            )}
          </>
        }
        below={
          <>
            {view.status === 'failed' && (
              <p role="alert" className="mb-6 text-lg">
                <strong>This answer is cut short.</strong>{' '}
                {view.error === 'Stopped.' ? 'You stopped it.' : view.error}{' '}
                <button
                  type="button"
                  onClick={() => ask(view.question)}
                  className="link min-h-11 font-bold"
                >
                  Try again
                </button>
              </p>
            )}
            <AskForm label={followUp ? 'Ask a follow-up' : 'Ask another question'} />
          </>
        }
      />
      {view.status !== 'streaming' && (
        <div className="wrap mt-14">
          <RecordedBoard
            title={stopped ? 'Recorded answers, ready now' : 'More recorded answers'}
            short
          />
        </div>
      )}
    </>
  );
}

function serverNews(waking: boolean, unreachable: boolean): string {
  if (unreachable)
    return 'Can’t reach the server right now. The recorded answers below still play.';
  if (!waking) return '';
  return IS_LOCAL_API
    ? 'Waiting for the local API to answer.'
    : 'The server is waking up, which takes up to a minute. You can ask now.';
}
