import Link from 'next/link';
import type { ReactNode } from 'react';
import { formatTokens } from '@/lib/presentation';
import type { RunView } from '@/lib/run-state';
import { lastEnd, numberWord, runSteps, shortSeconds } from '@/lib/run-steps';
import { RunLine } from './RunLine';
import { RunMap } from './RunMap';
import { Timetable } from './Timetable';

/** How an answer was reached: the map, then a timetable of every step. */
export function HowFound({ view, linked = false }: { view: RunView; linked?: boolean }) {
  const steps = runSteps(view);
  const cited = new Set(view.citations.map((citation) => citation.evidenceId));
  const totalMs = view.latencyMs ?? lastEnd(steps);
  const facts: [string, ReactNode][] = [
    ['Model', view.models.join(', ')],
    [
      'Tokens',
      view.usage &&
        `${formatTokens(view.usage.inputTokens)} in, ${formatTokens(view.usage.outputTokens)} out`,
    ],
    ['Cost', view.costUsd !== null && `$${view.costUsd.toFixed(4)}`],
  ];

  return (
    <>
      <div className="hidden lg:block">
        <RunMap steps={steps} cited={cited} />
      </div>
      <p className="mb-6 max-w-[80ch] text-lg leading-[27px] md:text-xl md:leading-[30px] lg:mt-6">
        {whereTheTimeWent(steps, totalMs, view.answeredAtMs !== null)}
      </p>
      <div className="lg:hidden">
        <RunLine steps={steps} cited={cited} totalMs={totalMs} />
      </div>
      <div className="hidden lg:block">
        <Timetable steps={steps} cited={cited} totalMs={totalMs} />
      </div>
      <div className="mt-5 flex flex-wrap justify-between gap-x-12 gap-y-3 max-lg:border-t-4 max-lg:border-ink max-lg:pt-4">
        <dl className="flex flex-wrap gap-x-9 gap-y-2">
          {facts.map(
            ([name, value]) =>
              value && (
                <div key={name} className="flex gap-2">
                  <dt className="text-soft">{name}</dt>
                  <dd className="font-semibold">{value}</dd>
                </div>
              ),
          )}
        </dl>
        {linked && view.runId && (
          <p className="max-w-[52ch] text-base leading-[23px] text-soft">
            <Link href={`/history/${view.runId}`} className="link font-bold text-ink">
              Link to this answer
            </Link>
            . It opens only from its own link: there is no public list of what people asked.
          </p>
        )}
      </div>
    </>
  );
}

function whereTheTimeWent(
  steps: ReturnType<typeof runSteps>,
  totalMs: number,
  answered: boolean,
): string {
  const rounds = steps.filter((step) => step.kind === 'round');
  const searches = rounds.flatMap((round) => round.searches);
  if (searches.length === 0) return 'It stopped before it searched anything.';
  // Searches in a round overlap, so a round counts once, from its first start to its last end.
  const searching = rounds.reduce(
    (sum, round) =>
      sum +
      Math.max(...round.searches.map((search) => search.endMs ?? totalMs)) -
      Math.min(...round.searches.map((search) => search.startMs)),
    0,
  );
  const count =
    searches.length === 1 ? 'The search' : `The ${numberWord(searches.length)} searches`;
  return `${count} took ${shortSeconds(searching)} of the ${shortSeconds(totalMs)}. ${
    answered
      ? 'The rest was the model reading, deciding and writing.'
      : 'It never got as far as writing an answer.'
  }`;
}
