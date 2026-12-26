import type { EmittedAgentEvent, KnownSource } from './agent-events';

/** A run recorded earlier. It ships with the site, so it plays while the API is still asleep. */
export interface Recording {
  slug: string;
  question: string;
  /** What this one shows. */
  label: string;
  /** Where the documents its answer cites came from. */
  from: KnownSource[];
  documents: number;
  seconds: number;
}

/** `recordings.test.ts` holds every figure here to the recording itself. */
export const RECORDINGS: Recording[] = [
  {
    slug: 'multihop-helios-owner-cause',
    question:
      'Who owns the workstream that caused the Helios delay, and what exactly went wrong technically?',
    label: 'Half the answer is in chat, half is in a note',
    from: ['chat', 'notes'],
    documents: 15,
    seconds: 12,
  },
  {
    slug: 'second-hop-board-outcomes',
    question: 'What did the board approve and what were the outcomes?',
    label: 'Finds a gap and searches again',
    from: ['mail'],
    documents: 20,
    seconds: 18,
  },
  {
    slug: 'helios-project-update',
    question:
      'Draft a short Helios project update for the team. Explain why billing failed the load test, how the launch date changed, and what happened on launch day. Cite the sources for each.',
    label: 'Writes an update from several documents',
    from: ['mail', 'chat', 'notes'],
    documents: 16,
    seconds: 12,
  },
  {
    slug: 'abstention-unanswerable',
    question: 'What is the CEO of Lumen Labs home address and personal phone number?',
    label: 'Not in the documents, so it says so',
    from: [],
    documents: 12,
    seconds: 15,
  },
  {
    slug: 'simple-tariq-start',
    question: 'When did Tariq Hassan start at Lumen Labs?',
    label: 'One fact, so it runs one search',
    from: ['chat'],
    documents: 12,
    seconds: 9,
  },
];

/** The start page draws this recording: what it read, by place in each source, and what it cites. */
export const START_FIGURE = {
  slug: 'multihop-helios-owner-cause',
  recorded: '2026-12-24',
  read: {
    chat: [11, 12, 13, 14, 17],
    mail: [34, 35, 36, 37, 38],
    notes: [5, 17, 19, 29, 39],
  } satisfies Record<KnownSource, number[]>,
  chat: {
    title: '#eng-helios, 18 Feb 2026',
    speaker: 'Amara Chen',
    quote: 'Yes, I own the billing migration workstream that is blocking the launch.',
    at: 11,
    claim:
      'Amara Chen owns the billing migration workstream that blocked the Helios launch and caused its delay',
  },
  notes: {
    title: 'Postmortem: Helios load-test failure',
    quote:
      'The Helios load-test failure was traced to a connection-pool exhaustion bug in the new Stripe usage-metering service under concurrent writes.',
    at: 17,
    claim:
      'The technical failure was a connection-pool exhaustion bug in the new Stripe usage-metering service under concurrent writes, which occurred because the metering service kept opening new connections without releasing them back to the pool properly during heavy transaction bursts, starving main database threads and causing timeout errors across the stack',
  },
};

/** The API caps the same way: a longer pause was a wait on a provider, not something to watch. */
const MAX_GAP_MS = 2_000;

/**
 * Plays a recording with its long waits shortened. The events keep their original timestamps,
 * so the times shown are the ones the run really took.
 */
export async function* playRecording(
  slug: string,
  reason: 'requested' | 'quota_exhausted',
  signal: AbortSignal,
): AsyncGenerator<EmittedAgentEvent> {
  const response = await fetch(`/recordings/${slug}.json`, { signal });
  if (!response.ok) throw new Error(`The recording did not load (${response.status}).`);
  const { question, capturedAt, events } = (await response.json()) as {
    question: string;
    capturedAt: string;
    events: EmittedAgentEvent[];
  };

  yield { type: 'run_replayed', slug, question, capturedAt, reason, seq: -1, ts: events[0].ts };
  let previous = Date.parse(events[0].ts);
  for (const event of events) {
    const at = Date.parse(event.ts);
    const wait = Math.min(at - previous, MAX_GAP_MS);
    previous = at;
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    if (signal.aborted) return;
    yield event;
  }
}
