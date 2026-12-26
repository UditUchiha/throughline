'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, fetchRun, type RunTrace } from '@/lib/api';
import { formatSeconds } from '@/lib/narrate';
import { formatDateTime } from '@/lib/presentation';
import { applyEvent, startRun } from '@/lib/run-state';
import { timelineRows, type TimelineRow } from '@/lib/timeline';
import { Result } from './Result';

export function PastRunView({ runId }: { runId: string }) {
  const [trace, setTrace] = useState<RunTrace | 'loading' | 'gone' | 'failed'>('loading');

  useEffect(() => {
    const controller = new AbortController();
    fetchRun(runId, controller.signal).then(setTrace, (error: unknown) => {
      if (controller.signal.aborted) return;
      setTrace(error instanceof ApiError && error.status === 404 ? 'gone' : 'failed');
    });
    return () => controller.abort();
  }, [runId]);

  return (
    <div className="mt-6 sm:mt-10">
      <Link
        href="/history"
        className="text-sm font-semibold text-annotation underline-offset-4 hover:underline"
      >
        All past questions
      </Link>

      {trace === 'loading' && (
        <p role="status" className="mt-8 text-graphite">
          Loading this answer…
        </p>
      )}
      {trace === 'gone' && (
        <p role="alert" className="mt-8 max-w-[62ch] text-ink">
          This answer is no longer kept. The server holds only the most recent ones and loses them
          when it restarts.
        </p>
      )}
      {trace === 'failed' && (
        <p role="alert" className="mt-8 max-w-[62ch] border-l-2 border-alert pl-3 text-ink">
          Couldn’t load this answer. The server may be waking up, so try again in a minute.
        </p>
      )}
      {typeof trace !== 'string' && <Trace trace={trace} />}
    </div>
  );
}

function Trace({ trace: { run, spans } }: { trace: RunTrace }) {
  const view = useMemo(() => run.events.reduce(applyEvent, startRun(run.question)), [run]);
  const rows = useMemo(() => timelineRows(run, spans), [run, spans]);

  const timing = (
    <>
      {run.error && (
        <p className="mt-6 max-w-[62ch] border-l-2 border-alert pl-3 text-ink">
          This answer failed: {run.error}
        </p>
      )}
      <section aria-labelledby="timeline-heading" className="mt-12 max-w-[62ch]">
        <h2 id="timeline-heading" className="font-serif text-2xl text-ink">
          Where the time went
        </h2>
        <p className="mt-2 text-graphite">
          Asked {formatDateTime(run.startedAt)}. It took {formatSeconds(run.latencyMs)} in all.
        </p>
        <ol className="mt-6 space-y-5">
          {rows.map((row) => (
            <Row key={row.id} row={row} />
          ))}
        </ol>
      </section>
    </>
  );
  return <Result view={view} timing={timing} />;
}

function Row({ row }: { row: TimelineRow }) {
  return (
    <li>
      <div className="flex items-baseline justify-between gap-4">
        <span className="font-semibold text-ink">{row.label}</span>
        <span className="shrink-0 text-sm text-graphite tabular-nums">
          {formatSeconds(row.durationMs)}
        </span>
      </div>
      {row.detail && <p className="truncate text-sm text-graphite">{row.detail}</p>}
      {row.error && <p className="text-sm text-alert">Failed: {row.error}</p>}
      <div aria-hidden="true" className="mt-2 h-1.5 rounded-full bg-rule/60">
        <div
          className={`h-full min-w-1 rounded-full ${row.error ? 'bg-alert' : 'bg-annotation'}`}
          style={{ marginLeft: `${row.startPercent}%`, width: `${row.widthPercent}%` }}
        />
      </div>
    </li>
  );
}
