import type { Line } from './lines';
import { numberWord, searchNote, shortSeconds, type RunStep, type SearchStep } from './run-steps';

/** How far apart two lines run side by side: two lines of title, the track, and a note. */
const LANE = 98;
const FIRST_STOP = 128;
/** From where the lines rejoin to the check after them, and from the last check to the answer. */
const TO_CHECK = 54;
const TO_ANSWER = 126;
const MARGIN = 20;
/** Room for a search's title while the number of rounds is not known yet. */
const LIVE_RUN = 230;
const MIN_RUN = 150;

export interface RunMap {
  width: number;
  height: number;
  segments: { key: string; path: string; line: Line; done: boolean }[];
  stops: { key: string; x: number; y: number; label: string; time: string; last: boolean }[];
  tracks: {
    key: string;
    x: number;
    y: number;
    width: number;
    search: SearchStep;
    note: string;
    dots: { key: string; x: number; cited: boolean; isNew: boolean }[];
  }[];
}

/**
 * The run as a line map: the question leaves, splits into one line per search, and rejoins at
 * each check. Not to scale, like any line map. `fill` stretches a finished run to that width;
 * without it the map only ever grows to the right, so nothing moves while a run is watched.
 */
export function runMap(
  steps: RunStep[],
  options: { cited?: Set<string>; fill?: number; running?: boolean } = {},
): RunMap {
  const { cited = new Set<string>(), fill, running = false } = options;
  const rounds = steps.filter((step) => step.kind === 'round');
  // A live run is drawn before it is known to split, and most split into three.
  const lanes = Math.max(fill ? 1 : 3, ...rounds.map((round) => round.searches.length));
  const middle = 62 + ((lanes - 1) / 2) * LANE;
  const slopes = rounds.reduce(
    (sum, { searches }) => sum + MARGIN + (searches.length - 1) * LANE + TO_CHECK,
    0,
  );
  const spare = (fill ?? 0) - FIRST_STOP - slopes - TO_ANSWER - MARGIN;
  const run = fill ? Math.max(spare / Math.max(rounds.length, 1), MIN_RUN) : LIVE_RUN;

  const map: RunMap = {
    width: 0,
    height: middle + ((lanes - 1) / 2) * LANE + 58 + 52,
    segments: [],
    stops: [{ key: 'asked', x: 14, y: middle, label: 'Asked', time: '0 s', last: false }],
    tracks: [],
  };
  const straight = (key: string, from: number, to: number, done: boolean) =>
    map.segments.push({ key, path: `M${from} ${middle} H${to}`, line: 'all', done });
  const stop = (key: string, x: number, label: string, ms: number, last = false) =>
    map.stops.push({ key, x, y: middle, label, time: shortSeconds(ms), last });

  const opening = steps.findIndex((step) => step.kind === 'round');
  const before = steps.slice(0, opening === -1 ? steps.length : opening).at(-1);
  const left = before?.kind === 'think' && before.endMs !== null && opening !== -1;
  straight('first', 14, FIRST_STOP, left);
  if (left) stop('split', FIRST_STOP, before.short, before.endMs ?? 0);

  let x = FIRST_STOP;
  steps.slice(opening === -1 ? steps.length : opening).forEach((step, index) => {
    if (step.kind === 'round') {
      const reach = ((step.searches.length - 1) / 2) * LANE;
      const end = x + MARGIN + 2 * reach + run;
      step.searches.forEach((search, lane) => {
        const drop = (lane - (step.searches.length - 1) / 2) * LANE;
        const y = middle + drop;
        const slope = Math.abs(drop);
        map.segments.push({
          key: search.key,
          path: `M${x} ${middle} H${x + 10} L${x + 10 + slope} ${y} H${end - 10 - slope} L${end - 10} ${middle} H${end}`,
          line: search.line,
          done: search.endMs !== null,
        });
        const trackX = x + 16 + reach;
        const gap = Math.min(19, (run - 12) / Math.max(search.found.length, 1));
        map.tracks.push({
          key: search.key,
          x: trackX,
          y,
          width: run - 12,
          search,
          note: searchNote(search, running).replace(/ documents?/, ' found'),
          dots: search.found.map(({ evidence, isNew }, dot) => ({
            key: evidence.evidenceId,
            x: trackX + 6 + dot * gap,
            cited: cited.has(evidence.evidenceId),
            isNew,
          })),
        });
      });
      x = end;
      return;
    }
    const to = x + (step.stage === 'write' ? TO_ANSWER : TO_CHECK);
    straight(`${step.stage}-${index}`, x, to, step.endMs !== null);
    if (step.endMs !== null) {
      stop(`${step.stage}-${index}`, to, step.short, step.endMs, step.stage === 'write');
    }
    x = to;
  });
  map.width = Math.max(x + MARGIN, fill ?? 0);
  return map;
}

/** What the map shows, for someone who cannot see it. */
export function describeMap(steps: RunStep[]): string {
  const rounds = steps.filter((step) => step.kind === 'round');
  if (rounds.length === 0) return 'Map of the run: the question has been asked.';
  const parts = rounds.map(({ searches }) =>
    searches.length === 1 ? 'one search' : `${numberWord(searches.length)} searches side by side`,
  );
  return `Map of the run: ${parts.join(', then a check, then ')}.`;
}
