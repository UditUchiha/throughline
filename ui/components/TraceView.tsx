'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { formatDateTime, formatTokens } from '@/lib/presentation';
import { shortSeconds } from '@/lib/run-steps';
import { loadTrace, savedRuns } from '@/lib/saved-runs';
import { formatCost, otherRuns, workDone, type TraceRun } from '@/lib/trace';
import { Sign, SignOpening } from './Sign';
import { Facts, Tag, TraceTimeline } from './TraceTimeline';

export const ALL_RUNS = (
  <Link href="/runs" className="link inline-block py-2.5 font-bold">
    All runs
  </Link>
);

export function TraceView({ runId }: { runId: string }) {
  const loaded = useTraces(runId);
  if (typeof loaded === 'string') return <NoTrace why={loaded} />;
  return <Trace run={loaded.traces[0]} others={otherRuns(loaded.saved, loaded.traces[0])} />;
}

type Loaded = { traces: TraceRun[]; saved: TraceRun[] } | 'loading' | 'gone' | 'failed';

/** Every run named, or why they can't be shown. */
export function useTraces(...runIds: string[]): Loaded {
  const [loaded, setLoaded] = useState<Loaded>('loading');
  const ids = runIds.join(' ');
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      Promise.all(ids.split(' ').map((id) => loadTrace(id, controller.signal))),
      savedRuns(),
    ]).then(
      ([traces, saved]) => !controller.signal.aborted && setLoaded({ traces, saved }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setLoaded(error instanceof ApiError && error.status === 404 ? 'gone' : 'failed');
      },
    );
    return () => controller.abort();
  }, [ids]);
  return loaded;
}

export function NoTrace({ why }: { why: 'loading' | 'gone' | 'failed' }) {
  return (
    <SignOpening
      title={{ loading: 'Inside a run', gone: 'No longer kept', failed: 'Couldn’t load it' }[why]}
      about={
        <span role={why === 'loading' ? 'status' : 'alert'}>
          {
            {
              loading: 'Loading it…',
              gone: 'The server holds only the most recent answers and loses them when it restarts. The saved test runs are always here.',
              failed: 'The server may be waking up, so try again in a minute.',
            }[why]
          }
        </span>
      }
    >
      <p>{ALL_RUNS}</p>
    </SignOpening>
  );
}

function Trace({ run, others }: { run: TraceRun; others: TraceRun[] }) {
  return (
    <article>
      <Sign>
        <h1 className="heading max-w-[44ch] pt-3 text-[25px] leading-7 md:pt-4 md:text-[40px] md:leading-[44px]">
          {run.question}
        </h1>
        <p className="mt-3 text-base leading-[23px] text-sign-soft md:text-[17px]">
          Asked {formatDateTime(run.startedAt)}. It took {shortSeconds(run.latencyMs)}:{' '}
          {workDone(run)}.
        </p>
      </Sign>
      <div className="wrap pt-6 md:pt-8">
        {run.error !== null && (
          <p role="alert" className="mb-6 max-w-[80ch] text-lg wrap-anywhere whitespace-pre-line">
            <strong>This run failed.</strong> {run.error}
          </p>
        )}
        <Facts
          facts={[
            ['Model', run.models.join(', ') || 'None answered'],
            [
              'Tokens',
              `${formatTokens(run.inputTokens)} in, ${formatTokens(run.outputTokens)} out`,
            ],
            ['Cost', formatCost(run.costUsd) ?? 'Unknown'],
          ]}
        />
        <Section title="Every step">
          <TraceTimeline run={run} />
        </Section>
        {run.answer !== null && (
          <Section title="Answer">
            <AnswerOf run={run} />
          </Section>
        )}
        {others.length > 0 && (
          <Section title="The same question, other runs">
            <ul className="border-b border-rule">
              {others.map((other) => (
                <li
                  key={other.runId}
                  className="flex flex-wrap items-center gap-x-6 border-t border-rule py-1.5"
                >
                  <Link href={`/runs/${other.runId}`} className="link py-2">
                    {formatDateTime(other.startedAt)}
                  </Link>
                  <span className="text-soft">
                    {shortSeconds(other.latencyMs)}, {workDone(other)}
                  </span>
                  {other.status === 'failed' && <Tag>Failed</Tag>}
                  <Link
                    href={compareLink(run, other)}
                    aria-label={`Compare with the run of ${formatDateTime(other.startedAt)}`}
                    className="link ml-auto py-2 font-bold"
                  >
                    Compare
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        )}
        <p className="mt-8">{ALL_RUNS}</p>
      </div>
    </article>
  );
}

/** The older run comes first, so what changed reads forwards. */
function compareLink(run: TraceRun, other: TraceRun): string {
  const [a, b] = other.startedAt < run.startedAt ? [other, run] : [run, other];
  return `/runs/compare?a=${a.runId}&b=${b.runId}`;
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="heading mb-3 text-[28px] leading-8 md:text-[34px] md:leading-10">{title}</h2>
      {children}
    </section>
  );
}

export function AnswerOf({ run }: { run: TraceRun }) {
  return (
    <p className="max-w-[72ch] text-lg leading-[28px] whitespace-pre-line">
      {/* The numbers point at passages this page does not hold. */}
      {run.answer?.replace(/\s*\[\d+(?:,\s*\d+)*\]/g, '') ?? 'It never wrote one.'}
    </p>
  );
}
