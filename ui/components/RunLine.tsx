import type { Line } from '@/lib/lines';
import { searchNote, shortSeconds, type RunStep } from '@/lib/run-steps';
import { FoundDocuments, ShareBar } from './Timetable';

const GAP = 16;
const railX = (lane: number) => 12 + GAP * lane;

/** The run's map stood on end, for a narrow screen. The first line is the trunk. */
export function RunLine({
  steps,
  running = false,
  cited,
  totalMs,
}: {
  steps: RunStep[];
  running?: boolean;
  cited?: Set<string>;
  /** Given for a finished run: each step then shows its share of the time. */
  totalMs?: number;
}) {
  const lanes = Math.max(
    1,
    ...steps.map((step) => (step.kind === 'round' ? step.searches.length : 1)),
  );
  const gutter = { gridTemplateColumns: `${railX(lanes - 1) + 24}px minmax(0,1fr)` };
  const bend = 14 + GAP * (lanes - 1);
  const time = (startMs: number, endMs: number | null) =>
    totalMs !== undefined &&
    endMs !== null && (
      <span className="flex-none whitespace-nowrap">{shortSeconds(endMs - startMs)}</span>
    );

  return (
    <ol>
      {steps.map((step, index) => {
        const last = index === steps.length - 1;
        if (step.kind === 'think') {
          const open = step.endMs === null;
          return (
            <li key={index} className="fade grid" style={gutter}>
              <div aria-hidden="true" className="relative">
                {index > 0 && <Rail line="all" lane={0} from="-1px" to="calc(100% - 14px)" />}
                {(!last || (open && running)) && (
                  <Rail line="all" lane={0} from="14px" to="-1px" ahead={open} />
                )}
                <Stop line="all" lane={0} waiting={open} end={last && !open} />
              </div>
              <div className="pb-[22px]">
                <div className="flex justify-between gap-3">
                  <span className="text-lg leading-[27px] font-bold">{step.title}</span>
                  {time(step.startMs, step.endMs)}
                </div>
                {totalMs !== undefined && (
                  <ShareBar
                    line="all"
                    startMs={step.startMs}
                    endMs={step.endMs}
                    totalMs={totalMs}
                  />
                )}
                {step.details.map((detail) => (
                  <p key={detail} className="mt-1 text-base leading-[23px] text-soft">
                    {detail}
                  </p>
                ))}
              </div>
            </li>
          );
        }

        const { searches } = step;
        const arrived = searches.every((search) => search.endMs !== null);
        return (
          <li key={index}>
            <Bend searches={searches} height={bend} out />
            <ul>
              {searches.map((search, lane) => (
                <li key={search.key} className="fade grid" style={gutter}>
                  <div aria-hidden="true" className="relative">
                    {searches.map((other, otherLane) => (
                      <Rail
                        key={other.key}
                        line={other.line}
                        lane={otherLane}
                        from="-1px"
                        to="-1px"
                        ahead={other.endMs === null}
                      />
                    ))}
                    <Stop line={search.line} lane={lane} waiting={search.endMs === null} />
                  </div>
                  <div className={`on-${search.line} pb-[18px]`}>
                    <div className="flex justify-between gap-3">
                      <span className="pt-0.5 leading-6">{search.title}</span>
                      {time(search.startMs, search.endMs)}
                    </div>
                    {totalMs !== undefined && (
                      <ShareBar
                        line={search.line}
                        startMs={search.startMs}
                        endMs={search.endMs}
                        totalMs={totalMs}
                      />
                    )}
                    {totalMs === undefined || search.found.length === 0 ? (
                      <p className="mt-1 text-base leading-[22px] font-semibold text-line">
                        {searchNote(search, running)}
                      </p>
                    ) : (
                      <FoundDocuments search={search} cited={cited} />
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {arrived && !last && <Bend searches={searches} height={bend} />}
          </li>
        );
      })}
    </ol>
  );
}

function Rail({
  line,
  lane,
  from,
  to,
  ahead = false,
}: {
  line: Line;
  lane: number;
  from: string;
  to: string;
  ahead?: boolean;
}) {
  return (
    <i
      className={`rail on-${line} ${ahead ? 'ahead' : ''}`}
      style={{ left: railX(lane) - 4, top: from, bottom: to }}
    />
  );
}

function Stop({
  line,
  lane,
  waiting,
  end = false,
}: {
  line: Line;
  lane: number;
  waiting: boolean;
  end?: boolean;
}) {
  return (
    <i
      className={`on-${line} absolute top-[5px] size-[18px] rounded-full border-[5px] ${
        waiting ? 'border-idle' : 'border-line'
      } ${end ? 'bg-mark' : 'bg-ground'}`}
      style={{ left: railX(lane) - 9 }}
    />
  );
}

/** Where the lines leave the trunk, or come back to it. */
function Bend({
  searches,
  height,
  out = false,
}: {
  searches: { key: string; line: Line }[];
  height: number;
  out?: boolean;
}) {
  const trunk = railX(0);
  const path = (lane: number) => {
    const x = railX(lane);
    if (lane === 0) return `M${trunk} -1 V${height + 1}`;
    return out
      ? `M${trunk} 0 V6 L${x} ${6 + GAP * lane} V${height + 1}`
      : `M${x} -1 V${height - 6 - GAP * lane} L${trunk} ${height - 6} V${height + 1}`;
  };
  return (
    <svg aria-hidden="true" width="90" height={height} className="block overflow-visible">
      {/* The trunk is drawn last, over the lines that leave it. */}
      {[...searches.entries()].reverse().map(([lane, { key, line }]) => (
        <path key={key} d={path(lane)} className={`track on-${line} [stroke-width:8]`} />
      ))}
    </svg>
  );
}
