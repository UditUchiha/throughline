import type { ReactNode } from 'react';
import { shortSeconds } from '@/lib/run-steps';
import { axisMarks, traceRows, type TraceRow, type TraceRun } from '@/lib/trace';
import { Badge } from './Lines';
import { ShareBar } from './Timetable';

const COLUMNS = 'md:grid md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)_5rem] md:gap-x-6';

/** Every step on one time scale, with its searches and model calls under it. */
export function TraceTimeline({
  run,
  scaleMs = run.latencyMs,
}: {
  run: TraceRun;
  /** Longer than the run when it is drawn beside a longer one. */
  scaleMs?: number;
}) {
  const { rows, hidden } = traceRows(run);
  return (
    <>
      <div
        aria-hidden="true"
        className={`${COLUMNS} hidden bg-black py-2.5 text-base leading-[22px] font-semibold text-white`}
      >
        <span className="pl-4">Step</span>
        <span className="relative">
          {axisMarks(scaleMs).map((at) => (
            <span
              key={at}
              className="absolute border-l-2 border-board-rule pl-1.5 whitespace-nowrap"
              // The last mark has no room for its number when it is close to the end.
              style={{ left: `${(at / scaleMs) * 100}%` }}
            >
              {at / scaleMs < 0.94 && `${at / 1000} s`}
            </span>
          ))}
        </span>
        <span className="pr-4 text-right">Took</span>
      </div>
      <ol className="max-md:border-t-4 max-md:border-ink">
        {rows.map((row) => (
          <Row key={row.id} row={row} scaleMs={scaleMs} />
        ))}
      </ol>
      {hidden > 0 && (
        <p className="mt-3 text-base text-soft">
          {hidden === 1 ? 'One step' : `${hidden} steps`} that took under 10 milliseconds{' '}
          {hidden === 1 ? 'is' : 'are'} left out.
        </p>
      )}
    </>
  );
}

function Row({ row, scaleMs }: { row: TraceRow; scaleMs: number }) {
  return (
    <li className="border-b border-rule">
      <details open={row.error !== null}>
        <summary
          className={`${COLUMNS} list-none py-2.5 hover:bg-tint [&::-webkit-details-marker]:hidden`}
        >
          <span
            className={`flex min-w-0 items-center gap-2.5 md:pl-4 ${row.depth ? 'pl-5 md:pl-10' : ''}`}
          >
            {row.kind === 'tool' && <Badge line={row.line} />}
            <span className={`truncate ${row.depth ? '' : 'text-[19px] font-bold'}`}>
              {row.label}
            </span>
            {row.error !== null && <Tag>Failed</Tag>}
            {row.slow && <Tag>Slow</Tag>}
            <span className="ml-auto flex-none md:hidden">{shortSeconds(row.durationMs)}</span>
          </span>
          <span className="block self-center max-md:mt-1">
            <ShareBar
              line={row.line}
              startMs={row.startMs}
              endMs={row.startMs + row.durationMs}
              totalMs={scaleMs}
            />
          </span>
          <span className="hidden self-center pr-4 text-right md:block">
            {shortSeconds(row.durationMs)}
          </span>
        </summary>
        <div className="pt-1 pb-4 pl-5 md:pl-10">
          {row.query && <p className="mb-2 max-w-[80ch]">Looked for “{row.query}”</p>}
          {row.error !== null && (
            <p className="mb-2 max-w-[80ch] font-semibold wrap-anywhere whitespace-pre-line">
              {row.error}
            </p>
          )}
          <Facts
            facts={[
              ['Started after', shortSeconds(row.startMs)],
              ['Took', shortSeconds(row.durationMs)],
              ...row.facts,
            ]}
          />
        </div>
      </details>
    </li>
  );
}

export function Facts({ facts }: { facts: [string, ReactNode][] }) {
  return (
    <dl className="flex flex-wrap gap-x-9 gap-y-1">
      {facts.map(([name, value]) => (
        <div key={name} className="flex gap-2">
          <dt className="text-soft">{name}</dt>
          <dd className="font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="flex-none border-2 border-ink px-1.5 text-[15px] leading-5 font-bold">
      {children}
    </span>
  );
}
