import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EmittedAgentEvent, KnownSource } from './agent-events';
import { CORPUS_SIZE } from './lines';
import { runMap } from './run-map';
import { applyEvent, startRun, type RunView } from './run-state';
import { runSteps, searchNote, type RunStep } from './run-steps';

const ROOT = join(__dirname, '..', '..');
const SLUGS = readdirSync(join(ROOT, 'fixtures', 'runs')).map((file) => file.replace('.json', ''));

function load(slug: string): { question: string; events: EmittedAgentEvent[] } {
  return JSON.parse(readFileSync(join(ROOT, 'fixtures', 'runs', `${slug}.json`), 'utf8')) as {
    question: string;
    events: EmittedAgentEvent[];
  };
}
const replay = (slug: string, upTo?: number): RunView => {
  const { question, events } = load(slug);
  return events.slice(0, upTo).reduce(applyEvent, startRun(question));
};
const outline = (steps: RunStep[]) =>
  steps.map((step) => (step.kind === 'round' ? step.searches.length : step.stage));

describe('runSteps', () => {
  it('follows a run that found a gap and searched again', () => {
    const steps = runSteps(replay('second-hop-board-outcomes'));
    expect(outline(steps)).toEqual(['read', 'plan', 3, 'check', 2, 'check', 'write']);
    const round = steps[4];
    if (round.kind !== 'round') throw new Error('expected a round');
    expect(round.searches.map((search) => searchNote(search, false))).toEqual([
      'Email: 5 documents, 3 new',
      'Notes: 5 documents, 4 new',
    ]);
  });

  it('skips the plan for a question that needs one search', () => {
    expect(outline(runSteps(replay('simple-tariq-start')))).toEqual(['read', 1, 'check', 'write']);
  });

  it.each(SLUGS)('%s: always has exactly one thing going on until the answer', (slug) => {
    const { events } = load(slug);
    const answered = events.findIndex((event) => event.type === 'token_delta');
    for (let count = 1; count <= answered; count++) {
      const steps = runSteps(replay(slug, count));
      const open = steps.filter((step) =>
        step.kind === 'round'
          ? step.searches.some((search) => search.endMs === null)
          : step.endMs === null,
      );
      // Between "planned" and the first search there is a moment with nothing open.
      expect(open.length, `after ${count} events`).toBeLessThanOrEqual(1);
      expect(open.every((step) => step === steps.at(-1))).toBe(true);
    }
  });

  it.each(SLUGS)('%s: times run forward and end with the answer', (slug) => {
    const view = replay(slug);
    let clock = 0;
    for (const step of runSteps(view)) {
      const spans = step.kind === 'round' ? step.searches : [step];
      for (const { startMs, endMs } of spans) {
        expect(startMs).toBeGreaterThanOrEqual(clock - 50);
        expect(endMs).toBeGreaterThanOrEqual(startMs);
      }
      clock = Math.max(...spans.map((span) => span.endMs ?? 0));
    }
    expect(Math.abs(clock - (view.latencyMs ?? 0))).toBeLessThan(200);
  });
});

describe('runMap', () => {
  it.each(SLUGS)('%s: fills the width, with every stop and track inside it', (slug) => {
    const map = runMap(runSteps(replay(slug)), { fill: 1132 });
    expect(map.width).toBe(1132);
    expect(map.stops.at(-1)).toMatchObject({ last: true, x: 1112 });
    for (const track of map.tracks) {
      expect(track.x).toBeGreaterThan(0);
      expect(track.x + track.width).toBeLessThan(1132);
      expect(track.y).toBeLessThan(map.height);
      expect(track.dots.every((dot) => dot.x < track.x + track.width)).toBe(true);
    }
  });

  it('never moves what is already drawn while a run is watched', () => {
    const { events } = load('second-hop-board-outcomes');
    let before = new Map<string, string>();
    for (let count = 1; count <= events.length; count++) {
      const map = runMap(runSteps(replay('second-hop-board-outcomes', count)));
      const now = new Map(map.stops.map((stop) => [stop.key, `${stop.x},${stop.y}`]));
      for (const [key, place] of before) expect(now.get(key), key).toBe(place);
      before = now;
    }
  });
});

describe('CORPUS_SIZE', () => {
  it.each(Object.entries(CORPUS_SIZE))('counts every %s document', (source, size) => {
    const folder = join(ROOT, 'corpus', 'generated', source as KnownSource);
    const files = readdirSync(folder, { recursive: true, withFileTypes: true });
    expect(files.filter((file) => file.isFile()).length).toBe(size);
  });
});
