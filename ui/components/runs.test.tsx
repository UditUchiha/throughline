// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TraceRun } from '@/lib/trace';
import { makeRun, makeSpan } from '@/lib/trace.fixture';

// Next follows `history.replaceState`; outside it, this stands in for that.
const listeners = new Set<() => void>();
vi.mock('next/navigation', () => ({
  useSearchParams: () => {
    const search = useSyncExternalStore(
      (changed) => {
        listeners.add(changed);
        return () => listeners.delete(changed);
      },
      () => window.location.search,
    );
    return new URLSearchParams(search);
  },
}));

const RUNS: TraceRun[] = [
  makeRun({ runId: 'first', startedAt: '2026-12-01T10:00:00.000Z', latencyMs: 9_000 }),
  makeRun({ runId: 'second', startedAt: '2026-12-02T10:00:00.000Z', latencyMs: 4_000 }),
  makeRun({
    runId: 'broken',
    question: 'When did Helios launch?',
    startedAt: '2026-12-01T10:00:00.000Z',
    status: 'failed',
    answer: null,
    error: 'Every provider failed',
    models: [],
    spans: [
      makeSpan('t', 'node', 'triage', 0, 12_000, { error: 'Rate limit reached' }),
      makeSpan('m', 'tool', 'mail_search', 0, 400, {
        parentSpanId: 't',
        attributes: { query: 'Helios launch date', evidenceCount: 5 },
      }),
    ],
  }),
];

beforeEach(() => {
  vi.resetModules(); // `savedRuns` keeps what it loaded.
  window.history.replaceState(null, '', '/runs');
  const replaceState = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, 'replaceState').mockImplementation((...args) => {
    replaceState(...args);
    listeners.forEach((changed) => changed());
  });
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      Promise.resolve(
        url === '/runs.json'
          ? Response.json(RUNS)
          : Response.json({ message: 'No recorded run' }, { status: 404 }),
      ),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const questions = () => screen.queryAllByRole('listitem').map((item) => item.textContent);

it('filters the list, and keeps the filter in the address', async () => {
  const { RunsView } = await import('./RunsView');
  render(<RunsView />);
  expect(await screen.findAllByRole('listitem')).toHaveLength(3);

  await userEvent.selectOptions(screen.getByLabelText('Show'), 'Something failed');
  expect(questions()).toEqual([expect.stringContaining('When did Helios launch?')]);
  expect(window.location.search).toBe('?show=failed');

  await userEvent.type(screen.getByLabelText('Find a question'), 'billing');
  expect(questions()).toEqual([]);
  expect(screen.getByRole('status').textContent).toBe('No run matches that.');
  expect(window.location.search).toBe('?show=failed&q=billing');
});

it('opens on the filter a link asks for', async () => {
  window.history.replaceState(null, '', '/runs?show=repeated&sort=slowest');
  const { RunsView } = await import('./RunsView');
  render(<RunsView />);
  await screen.findAllByRole('listitem');
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
    '/runs/first',
    '/runs/second',
  ]);
});

it('opens a failed step by itself, and any other step when it is picked', async () => {
  const { TraceView } = await import('./TraceView');
  render(<TraceView runId="broken" />);
  const [step, search] = await screen.findAllByRole('listitem');

  expect(step.querySelector('details')?.open).toBe(true);
  expect(within(step).getByText('Rate limit reached')).toBeTruthy();
  expect(within(step).getByText('Slow')).toBeTruthy();

  expect(search.querySelector('details')?.open).toBe(false);
  await userEvent.click(within(search).getByText('Searched email'));
  expect(search.querySelector('details')?.open).toBe(true);
  expect(within(search).getByText('Looked for “Helios launch date”')).toBeTruthy();
});

it('offers to compare a run only with others of the same question', async () => {
  const { TraceView } = await import('./TraceView');
  // The later run, which still comes second.
  render(<TraceView runId="second" />);
  const compare = await screen.findAllByRole('link', { name: /^Compare with/ });
  expect(compare.map((link) => link.getAttribute('href'))).toEqual([
    '/runs/compare?a=first&b=second',
  ]);
});

it('compares two runs', async () => {
  const { CompareView } = await import('./CompareView');
  render(<CompareView a="first" b="second" />);
  const row = await screen.findByRole('row', { name: /^Time/ });
  expect(
    within(row)
      .getAllByRole('cell')
      .map((cell) => cell.textContent),
  ).toEqual(['9.0 s', '4.0 s', '5.0 s less']);
});

it('opens a question asked live, which only the API holds', async () => {
  const { inputTokens, outputTokens, answer, ...run } = RUNS[0];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      Promise.resolve(
        Response.json(
          url === '/runs.json'
            ? RUNS
            : {
                run: {
                  ...run,
                  runId: 'live',
                  usage: { inputTokens, outputTokens },
                  answer: { text: answer },
                  events: [],
                },
                spans: RUNS[2].spans,
              },
        ),
      ),
    ),
  );
  const { TraceView } = await import('./TraceView');
  render(<TraceView runId="live" />);
  expect(await screen.findByText('Judged the question')).toBeTruthy();
  expect(screen.getByText('Amara Chen.')).toBeTruthy();
  expect(screen.getByText('1.0k in, 100 out')).toBeTruthy();
});

it('tells a run that is gone from one that could not be loaded', async () => {
  const { TraceView } = await import('./TraceView');
  const { unmount } = render(<TraceView runId="unknown" />);
  expect(await screen.findByRole('heading', { name: 'No longer kept' })).toBeTruthy();
  unmount();

  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
  );
  vi.resetModules();
  const fresh = await import('./TraceView');
  render(<fresh.TraceView runId="unknown" />);
  expect(await screen.findByRole('heading', { name: 'Couldn’t load it' })).toBeTruthy();
});
