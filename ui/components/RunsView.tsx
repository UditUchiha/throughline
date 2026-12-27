'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { formatDateTime } from '@/lib/presentation';
import { plural, shortSeconds } from '@/lib/run-steps';
import { savedRuns } from '@/lib/saved-runs';
import {
  formatCost,
  oneOf,
  selectRuns,
  SHOWS,
  SORTS,
  traceRows,
  workDone,
  type Show,
  type Sort,
  type TraceRun,
} from '@/lib/trace';
import { Tag } from './TraceTimeline';

const SHOW_LABELS: Record<Show, string> = {
  all: 'All runs',
  failed: 'Something failed',
  slow: 'A step over 10 seconds',
  repeated: 'Asked more than once',
};
const SORT_LABELS: Record<Sort, string> = {
  newest: 'Newest first',
  slowest: 'Slowest first',
  dearest: 'Most expensive first',
};

/** The saved test runs. What is shown is kept in the address, so a filtered list can be linked to. */
export function RunsView() {
  const [runs, setRuns] = useState<TraceRun[] | 'loading' | 'failed'>('loading');
  useEffect(() => {
    let left = false;
    savedRuns().then(
      (loaded) => !left && setRuns(loaded),
      () => !left && setRuns('failed'),
    );
    return () => {
      left = true;
    };
  }, []);

  const params = useSearchParams();
  const show = oneOf(SHOWS, params.get('show'));
  const sort = oneOf(SORTS, params.get('sort'));
  const text = params.get('q') ?? '';
  const change = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    const query = next.toString();
    window.history.replaceState(null, '', query ? `?${query}` : window.location.pathname);
  };

  if (runs === 'loading') return <p role="status">Loading the runs…</p>;
  if (runs === 'failed') {
    return <p role="alert">Couldn’t load the runs. Reload the page to try again.</p>;
  }
  const found = selectRuns(runs, { show, sort, text });
  return (
    <>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <Field label="Find a question" grow>
          <input
            type="search"
            value={text}
            onChange={(event) => change('q', event.target.value)}
            className="h-12 w-full border-3 border-ink bg-ground px-3"
          />
        </Field>
        <Choice label="Show" options={SHOW_LABELS} value={show} onPick={(v) => change('show', v)} />
        <Choice
          label="Order"
          options={SORT_LABELS}
          value={sort}
          onPick={(v) => change('sort', v)}
        />
      </div>
      <p role="status" className="mt-5 mb-2 text-base text-soft">
        {found.length === 0
          ? 'No run matches that.'
          : `${plural(found.length, 'run')}. A tall mark is a search, and the rest is the model.`}
      </p>
      <ul className="border-b border-rule">
        {found.map((run) => (
          <RunItem key={run.runId} run={run} />
        ))}
      </ul>
    </>
  );
}

function RunItem({ run }: { run: TraceRun }) {
  return (
    <li className="border-t border-rule">
      <Link
        href={`/runs/${run.runId}`}
        className="grid gap-x-10 gap-y-1 py-3.5 hover:bg-tint lg:grid-cols-[minmax(0,1fr)_16rem_4rem]"
      >
        <span className="min-w-0">
          <span className="text-lg font-medium">
            <span className="link">{run.question}</span>
          </span>{' '}
          {run.status === 'failed' && <Tag>Failed</Tag>}
          <span className="block text-base text-soft">
            {[formatDateTime(run.startedAt), workDone(run), formatCost(run.costUsd)]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        <span className="block self-center">
          <Shape run={run} />
        </span>
        <span className="self-center font-semibold lg:text-right">
          {shortSeconds(run.latencyMs)}
        </span>
      </Link>
    </li>
  );
}

/** The whole run in one bar: model calls lie on it, and each search stands up from it. */
function Shape({ run }: { run: TraceRun }) {
  const percent = (ms: number) => `${Math.min((ms / Math.max(run.latencyMs, 1)) * 100, 100)}%`;
  return (
    <span aria-hidden="true" className="relative block h-5">
      <span className="absolute inset-x-0 inset-y-[5px] bg-tint" />
      {traceRows(run)
        .rows.filter((row) => row.kind !== 'node')
        .map((row) => (
          <span
            key={row.id}
            className={`on-${row.line} absolute bg-line ${row.kind === 'tool' ? 'inset-y-0' : 'inset-y-[5px]'}`}
            style={{ left: percent(row.startMs), width: `max(4px, ${percent(row.durationMs)})` }}
          />
        ))}
    </span>
  );
}

function Field({ label, grow, children }: { label: string; grow?: boolean; children: ReactNode }) {
  return (
    <label className={`block max-w-full text-base font-bold ${grow ? 'min-w-60 flex-1' : ''}`}>
      {label}
      <span className="mt-1 block font-medium">{children}</span>
    </label>
  );
}

function Choice<T extends string>({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: Record<T, string>;
  value: T;
  onPick: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <select
        value={value}
        onChange={(event) => onPick(event.target.value)}
        className="h-12 max-w-full border-3 border-ink bg-ground px-3"
      >
        {(Object.keys(options) as T[]).map((option) => (
          <option key={option} value={option}>
            {options[option]}
          </option>
        ))}
      </select>
    </Field>
  );
}
