import type { Line } from '@/lib/lines';
import { searchNote, shortSeconds, type RunStep, type SearchStep } from '@/lib/run-steps';
import { displayTitle } from '@/lib/passage';
import { lineFor } from '@/lib/lines';
import { Badge, placeOf } from './Lines';

const COLUMNS = 'grid grid-cols-[88px_minmax(0,1fr)_minmax(0,300px)_76px] gap-x-6';

/** Every step with the time it started, how long it took and what it found. */
export function Timetable({
  steps,
  cited,
  totalMs,
}: {
  steps: RunStep[];
  cited: Set<string>;
  totalMs: number;
}) {
  return (
    <>
      <div
        aria-hidden="true"
        className={`${COLUMNS} bg-black py-2.5 text-base leading-[22px] font-semibold text-white`}
      >
        <span className="pl-4">Started</span>
        <span>What happened</span>
        <span>Share of the run</span>
        <span className="pr-4 text-right">Took</span>
      </div>
      <ol>
        {steps.flatMap((step, index) =>
          step.kind === 'round'
            ? step.searches.map((search) => (
                <Row
                  key={search.key}
                  line={search.line}
                  startMs={search.startMs}
                  endMs={search.endMs}
                  totalMs={totalMs}
                >
                  <div className={`on-${search.line} flex gap-3.5`}>
                    <Badge line={search.line} />
                    <div className="min-w-0 flex-1">
                      <span className="text-lg">{search.title}</span>
                      {search.found.length > 0 ? (
                        <FoundDocuments search={search} cited={cited} />
                      ) : (
                        <p className="text-base text-soft">{searchNote(search, false)}</p>
                      )}
                    </div>
                  </div>
                </Row>
              ))
            : [
                <Row key={index} line="all" totalMs={totalMs} {...step}>
                  <span className="text-[19px] font-bold">{step.title}</span>
                  {step.details.map((detail) => (
                    <p key={detail} className="text-base leading-[23px] text-soft">
                      {detail}
                    </p>
                  ))}
                </Row>,
              ],
        )}
      </ol>
    </>
  );
}

function Row({
  line,
  startMs,
  endMs,
  totalMs,
  children,
}: {
  line: Line;
  startMs: number;
  endMs: number | null;
  totalMs: number;
  children: React.ReactNode;
}) {
  return (
    <li className={`${COLUMNS} border-b border-rule`}>
      <span className="pt-3.5 pl-4 text-[21px] font-extrabold tabular-nums">
        {(startMs / 1000).toFixed(1)} s
      </span>
      <div className="min-w-0 pt-3.5 pb-3">{children}</div>
      <div className="pt-4">
        <ShareBar line={line} startMs={startMs} endMs={endMs} totalMs={totalMs} />
      </div>
      <span className="pt-3.5 pr-4 text-right text-lg">
        {endMs === null ? 'did not finish' : shortSeconds(endMs - startMs)}
      </span>
    </li>
  );
}

export function ShareBar({
  line,
  startMs,
  endMs,
  totalMs,
}: {
  line: Line;
  startMs: number;
  endMs: number | null;
  totalMs: number;
}) {
  const percent = (ms: number) => Math.min((ms / Math.max(totalMs, 1)) * 100, 100);
  const left = percent(startMs);
  return (
    <span aria-hidden="true" className={`on-${line} relative mt-1.5 block h-2.5 bg-tint`}>
      <span
        className="absolute inset-y-0 bg-line"
        style={{ left: `${left}%`, width: `max(4px, ${percent(endMs ?? totalMs) - left}%)` }}
      />
    </span>
  );
}

/** What one search found, closed until asked for. */
export function FoundDocuments({ search, cited }: { search: SearchStep; cited?: Set<string> }) {
  return (
    <details>
      <summary className="-my-[7px] w-fit list-none py-[11px] text-base leading-[22px] font-semibold text-line [&::-webkit-details-marker]:hidden">
        <span className="link">{searchNote(search, false)}</span>
      </summary>
      <ul className="pb-2">
        {search.found.map(({ evidence, isNew }) => {
          const wasCited = cited?.has(evidence.evidenceId);
          return (
            <li key={evidence.evidenceId} className="flex min-h-[34px] items-center gap-2.5">
              <Badge line={lineFor(evidence.source)} label={placeOf(evidence)} />
              <span className="min-w-0 truncate">{displayTitle(evidence.title)}</span>
              <span className="ml-auto flex-none text-base">
                <span className={wasCited ? 'mark' : ''}>
                  {wasCited ? 'cited' : isNew ? 'new' : 'already found'}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
