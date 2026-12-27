'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, fetchRun, type StoredRun } from '@/lib/api';
import { formatDateTime } from '@/lib/presentation';
import { applyEvent, startRun } from '@/lib/run-state';
import { HowFound } from './HowFound';
import { Result } from './Result';
import { SignOpening } from './Sign';

const ALL = (
  <Link href="/history" className="link inline-block py-2.5 font-bold">
    All your questions
  </Link>
);

export function PastRunView({ runId }: { runId: string }) {
  const [run, setRun] = useState<StoredRun | 'loading' | 'gone' | 'failed'>('loading');

  useEffect(() => {
    const controller = new AbortController();
    fetchRun(runId, controller.signal).then(
      (trace) => setRun(trace.run),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setRun(error instanceof ApiError && error.status === 404 ? 'gone' : 'failed');
      },
    );
    return () => controller.abort();
  }, [runId]);

  if (typeof run !== 'string') return <PastRun run={run} />;
  return (
    <SignOpening
      title={{ loading: 'A past answer', gone: 'No longer kept', failed: 'Couldn’t load it' }[run]}
      about={
        <span role={run === 'loading' ? 'status' : 'alert'}>
          {
            {
              loading: 'Loading it…',
              gone: 'The server holds only the most recent answers and loses them when it restarts.',
              failed: 'The server may be waking up, so try again in a minute.',
            }[run]
          }
        </span>
      }
    >
      <p>{ALL}</p>
    </SignOpening>
  );
}

function PastRun({ run }: { run: StoredRun }) {
  const view = useMemo(() => run.events.reduce(applyEvent, startRun(run.question)), [run]);
  const links = (
    <>
      {ALL}
      <Link href={`/runs/${run.runId}`} className="link inline-block py-2.5 font-bold">
        Every step and model call
      </Link>
    </>
  );
  const failed = view.answer === null && (
    <>
      <p role="alert" className="mb-8 text-lg">
        <strong>There’s no answer: it failed.</strong> {run.error ?? view.error}
      </p>
      <HowFound view={view} />
      <p className="mt-6 flex flex-wrap gap-x-6">{links}</p>
    </>
  );
  return (
    <Result
      view={view}
      intro={`Asked ${formatDateTime(run.startedAt)}.`}
      stopped={failed}
      actions={links}
    />
  );
}
