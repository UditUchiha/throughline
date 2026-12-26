'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { clearHistory, readHistory, type PastRun } from '@/lib/history';
import { formatDateTime } from '@/lib/presentation';

export function HistoryView() {
  const [runs, setRuns] = useState<PastRun[] | null>(null);

  // Read after mount: the page is prerendered, where there is no browser storage.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
  useEffect(() => setRuns(readHistory()), []);

  return (
    <div className="mt-6 max-w-[62ch] sm:mt-10">
      <h1 className="font-serif text-4xl leading-[1.1] text-ink sm:text-5xl">History</h1>
      <p className="mt-4 text-lg leading-relaxed text-graphite">
        The questions you asked from this browser. Open one to read its answer again and see how
        long each step took.
      </p>

      {runs?.length === 0 && (
        <p className="mt-8 text-ink">
          Nothing here yet.{' '}
          <Link
            href="/"
            className="font-semibold text-annotation underline-offset-4 hover:underline"
          >
            Ask a question
          </Link>{' '}
          and it will show up. Recorded answers are not kept.
        </p>
      )}

      {runs !== null && runs.length > 0 && (
        <>
          <ul className="mt-8 border-b border-rule">
            {runs.map((run) => (
              <li key={run.runId} className="border-t border-rule">
                <Link href={`/history/${run.runId}`} className="group block py-4">
                  <span className="font-serif text-lg leading-snug text-ink underline-offset-4 group-hover:underline">
                    {run.question}
                  </span>
                  <span className="mt-1 block text-sm text-graphite">
                    {formatDateTime(run.askedAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-sm text-graphite">
            Only this browser has the list.{' '}
            <button
              type="button"
              onClick={() => {
                clearHistory();
                setRuns([]);
              }}
              className="font-semibold text-annotation underline-offset-4 hover:underline"
            >
              Clear it
            </button>
          </p>
        </>
      )}
    </div>
  );
}
