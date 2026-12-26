'use client';

import Link from 'next/link';
import { useAsk } from '@/components/AskProvider';
import { AskForm } from '@/components/AskForm';
import { ExampleAnswer } from '@/components/ExampleAnswer';
import { ConnectionNotice, RunFailedNotice, WakingNotice } from '@/components/Notice';
import { QuestionPicker, TryNext } from '@/components/QuestionPicker';
import { Result } from '@/components/Result';
import { API_URL } from '@/lib/api';
import { sourcesSentence } from '@/lib/sources';

export default function AskPage() {
  const { view, waking, connectionError, sources, demo, newConversation } = useAsk();

  const notices = (waking || connectionError || view.error) && (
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
  );

  if (view.status !== 'idle') {
    return (
      <>
        {notices}
        {/* Keyed per run, so a followed citation or an open passage does not leak into the next. */}
        <Result key={view.startedAtMs} view={view} onNewConversation={newConversation} />
        <div className="mt-16 max-w-[62ch]">
          <AskForm />
          {view.status !== 'failed' && <TryNext />}
        </div>
        {/* A failed run points at the recorded answers, so they have to be on the page. */}
        {view.status === 'failed' && <QuestionPicker />}
      </>
    );
  }

  return (
    <>
      <div className="mt-6 grid gap-12 sm:mt-10 lg:grid-cols-[minmax(0,62ch)_minmax(0,1fr)] lg:gap-16">
        <div>
          <h1 className="font-serif text-4xl leading-[1.1] text-balance text-ink sm:text-5xl">
            Ask a company’s email, chat and notes
          </h1>
          <p className="mt-4 text-lg leading-relaxed text-graphite">
            Lumen Labs is a made-up company. Pick a question about it below, or write your own. You
            get an answer with the exact passages it came from.
          </p>
          <div className="mt-7">
            <AskForm />
          </div>
          {notices}
          <p className="mt-4 text-sm text-graphite">
            {sourcesSentence(sources)}{' '}
            <Link
              href="/sources"
              className="font-semibold text-annotation underline-offset-4 hover:underline"
            >
              See the sources
            </Link>
          </p>
        </div>
        <ExampleAnswer />
      </div>
      <QuestionPicker />
    </>
  );
}
