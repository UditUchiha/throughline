'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { clearHistory, readHistory, type PastRun } from '@/lib/history';
import { formatDateTime } from '@/lib/presentation';
import { SignOpening } from './Sign';

export function HistoryView() {
  const [runs, setRuns] = useState<PastRun[] | null>(null);

  // Read after mount: the page is prerendered, where there is no browser storage.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
  useEffect(() => setRuns(readHistory()), []);

  return (
    <>
      <SignOpening
        title="Your questions"
        about="The ones you asked from this browser. Opening an answer again doesn’t use up a live question."
      />
      <div className="wrap pt-9">
        {runs?.length === 0 && (
          <p className="text-lg">
            Nothing here yet.{' '}
            <Link href="/" className="link font-bold">
              Ask a question
            </Link>{' '}
            and it will show up. Recorded answers are not kept.
          </p>
        )}
        {runs !== null && runs.length > 0 && (
          <>
            <ul className="border-b border-rule">
              {runs.map((run) => (
                <li key={run.runId} className="border-t border-rule">
                  <Link
                    href={`/history/${run.runId}`}
                    className="grid gap-x-10 py-3.5 md:grid-cols-[minmax(0,1fr)_auto]"
                  >
                    <span className="text-lg font-medium">
                      <span className="link">{run.question}</span>
                    </span>
                    <span className="text-base text-soft">{formatDateTime(run.askedAt)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-base text-soft">
              Only this browser has the list.{' '}
              <button
                type="button"
                onClick={() => {
                  clearHistory();
                  setRuns([]);
                }}
                className="link min-h-11 font-bold text-ink"
              >
                Clear it
              </button>
            </p>
          </>
        )}
      </div>
    </>
  );
}
