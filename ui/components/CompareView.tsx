'use client';

import Link from 'next/link';
import { formatDateTime } from '@/lib/presentation';
import { shortSeconds } from '@/lib/run-steps';
import { compareRuns, type Comparison, type TraceRun } from '@/lib/trace';
import { Sign } from './Sign';
import { TraceTimeline } from './TraceTimeline';
import { ALL_RUNS, AnswerOf, NoTrace, Section, useTraces } from './TraceView';

export function CompareView({ a, b }: { a: string; b: string }) {
  const loaded = useTraces(a, b);
  if (typeof loaded === 'string') return <NoTrace why={loaded} />;
  const [first, second] = loaded.traces;
  return <Compared first={first} second={second} />;
}

function Compared({ first, second }: { first: TraceRun; second: TraceRun }) {
  const { totals, steps } = compareRuns(first, second);
  const scaleMs = Math.max(first.latencyMs, second.latencyMs);
  const runs = [
    { run: first, name: 'First run' },
    { run: second, name: 'Second run' },
  ];
  return (
    <article>
      <Sign>
        <h1 className="heading max-w-[44ch] pt-3 text-[25px] leading-7 md:pt-4 md:text-[40px] md:leading-[44px]">
          {first.question === second.question
            ? first.question
            : `${first.question} / ${second.question}`}
        </h1>
        <p className="mt-3 text-base leading-[23px] text-sign-soft md:text-[17px]">
          Two runs compared. The second took {shortSeconds(second.latencyMs)}, the first{' '}
          {shortSeconds(first.latencyMs)}.
        </p>
      </Sign>
      <div className="wrap pt-2">
        <Section title="What changed">
          <div className="overflow-x-auto" tabIndex={0} role="group" aria-label="What changed">
            <table className="w-full min-w-[34rem] text-left tabular-nums">
              <thead>
                <tr className="bg-black text-base text-white">
                  <th scope="col" className="py-2.5 pl-4 font-semibold">
                    <span className="sr-only">Measure</span>
                  </th>
                  {runs.map(({ run, name }) => (
                    <th key={name} scope="col" className="py-2.5 font-semibold">
                      {name}
                      <span className="block font-normal text-board-soft">
                        {formatDateTime(run.startedAt)}
                      </span>
                    </th>
                  ))}
                  <th scope="col" className="py-2.5 pr-4 font-semibold">
                    The second used
                  </th>
                </tr>
              </thead>
              <Rows comparisons={totals} />
              {steps.length > 0 && <Rows comparisons={steps} title="Time in each kind of step" />}
            </table>
          </div>
        </Section>
        {runs.map(({ run, name }) => (
          <Section key={name} title={name}>
            <p className="mb-3 text-soft">
              {run.models.join(', ') || 'No model answered'}.{' '}
              <Link href={`/runs/${run.runId}`} className="link font-bold text-ink">
                Open it
              </Link>
            </p>
            <TraceTimeline run={run} scaleMs={scaleMs} />
          </Section>
        ))}
        <Section title="The answers">
          <div className="grid gap-x-14 gap-y-8 lg:grid-cols-2">
            {runs.map(({ run, name }) => (
              <div key={name}>
                <h3 className="mb-1 font-bold">{name}</h3>
                <AnswerOf run={run} />
              </div>
            ))}
          </div>
        </Section>
        <p className="mt-8">{ALL_RUNS}</p>
      </div>
    </article>
  );
}

function Rows({ comparisons, title }: { comparisons: Comparison[]; title?: string }) {
  return (
    <tbody>
      {title && (
        <tr>
          <th scope="rowgroup" colSpan={4} className="pt-6 pb-1.5 pl-4 font-bold">
            {title}
          </th>
        </tr>
      )}
      {comparisons.map(({ name, a, b, change }) => (
        <tr key={name} className="border-b border-rule">
          <th scope="row" className="py-2.5 pl-4 font-medium">
            {name}
          </th>
          <td>{a}</td>
          <td>{b}</td>
          <td className={change ? 'pr-4 font-bold' : 'pr-4 text-soft'}>{change ?? 'The same'}</td>
        </tr>
      ))}
    </tbody>
  );
}
