import { describeMap, runMap } from '@/lib/run-map';
import type { RunStep } from '@/lib/run-steps';

/** The whole width of the page at 1280, less room for a scrollbar. */
const FULL = 1132;

/**
 * The run drawn as a line map, for wide screens; `RunLine` is the same run for narrow ones.
 * With `running`, trains move on the lines that have not arrived.
 */
export function RunMap({
  steps,
  cited,
  running = false,
}: {
  steps: RunStep[];
  cited?: Set<string>;
  running?: boolean;
}) {
  const map = runMap(steps, { cited, running, fill: running ? undefined : FULL });
  // Track and label colours come from the line; positions come from the map.
  return (
    <div className="overflow-x-auto overflow-y-hidden max-xl:[zoom:0.775]">
      <div
        role="img"
        aria-label={describeMap(steps)}
        className="relative"
        style={{ width: map.width, height: map.height }}
      >
        <svg
          aria-hidden="true"
          width={map.width}
          height={map.height}
          className="absolute inset-0 overflow-visible"
        >
          {map.segments.map((segment) => (
            <g key={segment.key} className={`on-${segment.line}`}>
              <path d={segment.path} className={`track ${segment.done ? '' : 'ahead'}`} />
              {!segment.done && running && (
                <path d={segment.path} pathLength={100} className="train" />
              )}
            </g>
          ))}
        </svg>

        {map.tracks.map((track) => (
          <div key={track.key} className={`on-${track.search.line}`}>
            <span
              className="fade absolute flex h-11 items-end text-base leading-5 font-semibold"
              style={{ left: track.x, top: track.y - 58, width: track.width }}
            >
              <span className="line-clamp-2">{track.search.title}</span>
            </span>
            <span
              className="fade absolute max-w-[230px] truncate text-base leading-[22px] font-semibold text-line"
              style={{ left: track.x, top: track.y + 12 }}
            >
              {track.note}
            </span>
            {track.dots.map((dot) => (
              <i
                key={dot.key}
                className={`fade absolute -translate-1/2 rounded-full ${
                  dot.cited
                    ? 'size-6 border-[6px] border-ink bg-mark'
                    : `size-[7px] bg-ground ${dot.isNew ? '' : 'opacity-40'}`
                }`}
                style={{ left: dot.x, top: track.y }}
              />
            ))}
          </div>
        ))}

        {map.stops.map((stop, index) => {
          const side = index === 0 ? 'left' : stop.last ? 'right' : 'center';
          const half = stop.last ? 17 : 12;
          const top = map.height - 52;
          return (
            <div key={stop.key} className="fade">
              <i
                className={`node ${stop.last ? 'last' : ''}`}
                style={{ left: stop.x - half, top: stop.y - half }}
              />
              <i
                className="absolute w-0.5 bg-idle"
                style={{ left: stop.x - 1, top: stop.y + 16, height: top - stop.y - 20 }}
              />
              <span
                className="absolute text-[17px] leading-[22px] font-bold whitespace-nowrap"
                style={{
                  left: stop.x,
                  top,
                  textAlign: side,
                  transform: `translateX(${{ left: '0', center: '-50%', right: '-100%' }[side]})`,
                }}
              >
                {stop.label}
                <br />
                <span className="text-base font-normal text-soft">{stop.time}</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
