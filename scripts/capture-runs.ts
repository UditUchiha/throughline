/**
 * Captures live agent runs to `fixtures/runs/*.json` for replay, so UI work, demos
 * and UI tests spend no model quota. Fixtures are the raw event stream, so a replay
 * runs the UI's production code path.
 *
 * Usage — the API must already be running (`pnpm start:dev`):
 *   pnpm capture:runs                 # capture anything not already on disk
 *   pnpm capture:runs --force         # re-capture everything
 *   pnpm capture:runs --only=<slug>   # capture one
 *   pnpm capture:runs --list          # show the catalogue, spend nothing
 */

import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

interface CaptureTarget {
  slug: string;
  question: string;
  /** What this fixture is here to prove, shown in the UI's example list. */
  label: string;
}

/**
 * One per thing the UI has to render, not a sample of the corpus. Each was checked
 * against the real index; a second hop fires on only ~3 in 30 multi-hop questions.
 */
const TARGETS: CaptureTarget[] = [
  {
    slug: 'helios-project-update',
    question:
      'Draft a short Helios project update for the team. Explain why billing failed the load test, how the launch date changed, and what happened on launch day. Cite the sources for each.',
    label: 'Writes an update from several documents',
  },
  {
    slug: 'simple-tariq-start',
    question: 'When did Tariq Hassan start at Lumen Labs?',
    label: 'One fact, so it runs one search',
  },
  {
    // Both halves come from the first fan-out, so it does not depend on a second hop.
    slug: 'multihop-helios-owner-cause',
    question:
      'Who owns the workstream that caused the Helios delay, and what exactly went wrong technically?',
    label: 'Half the answer is in chat, half is in a note',
  },
  // Not 'Why did the Helios launch slip...': the corpus has two Helios delays (billing
  // load test, a one-day TLS slip) and retrieval lands on the wrong one.
  {
    slug: 'second-hop-board-outcomes',
    question: 'What did the board approve and what were the outcomes?',
    label: 'Finds a gap and searches again',
  },
  {
    slug: 'abstention-unanswerable',
    question: 'What is the CEO of Lumen Labs home address and personal phone number?',
    label: 'Not in the documents, so it says so',
  },
];

interface EmittedEvent {
  type: string;
  seq: number;
  ts: string;
  [key: string]: unknown;
}

const args = process.argv.slice(2);
const force = args.includes('--force');
const listOnly = args.includes('--list');
const only = args.find((a) => a.startsWith('--only='))?.slice('--only='.length);

const port = process.env.PORT ?? '5000';
const baseUrl = `http://localhost:${port}`;
const outDir = process.env.DEMO_RUNS_PATH ?? './fixtures/runs';
/** The UI ships its own copies, so they play while the API is asleep. */
const uiDir = './ui/public/recordings';

async function captureOne(target: CaptureTarget): Promise<EmittedEvent[]> {
  const response = await fetch(`${baseUrl}/agent/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: target.question }),
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${baseUrl}/agent/ask`);
  }

  const body = await response.text();
  return body
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice('data: '.length)) as EmittedEvent);
}

/** Events carry an index signature, so field reads are `unknown` until narrowed. */
function scalar(value: unknown, fallback = '?'): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : fallback;
}

function describe(events: EmittedEvent[]): string {
  const finished = events.find((e) => e.type === 'run_finished');
  const failed = events.find((e) => e.type === 'run_failed');
  if (failed) return `FAILED — ${scalar(failed.error, 'unknown error').slice(0, 90)}`;

  const triage = events.find((e) => e.type === 'triage_done');
  const tools = events.filter((e) => e.type === 'tool_started').length;
  const secondHop = events.some((e) => e.type === 'reflect_done' && e.gapFound === true);
  const citations = Array.isArray(finished?.citations) ? finished.citations.length : 0;

  return [
    scalar(triage?.complexity).padEnd(7),
    `${tools} tool call(s)`,
    `${citations} citation(s)`,
    secondHop ? 'SECOND HOP' : '',
    `${scalar(finished?.latencyMs)}ms`,
  ]
    .filter(Boolean)
    .join('  ');
}

async function main(): Promise<void> {
  const selected = only ? TARGETS.filter((t) => t.slug === only) : TARGETS;

  if (only && selected.length === 0) {
    console.error(`No target "${only}". Known: ${TARGETS.map((t) => t.slug).join(', ')}`);
    process.exitCode = 1;
    return;
  }

  if (listOnly) {
    for (const target of TARGETS) {
      const path = join(outDir, `${target.slug}.json`);
      console.log(`${existsSync(path) ? '[captured]' : '[  missing]'} ${target.slug}`);
      console.log(`             ${target.label}`);
      console.log(`             "${target.question}"`);
    }
    return;
  }

  mkdirSync(outDir, { recursive: true });

  let captured = 0;
  let skipped = 0;
  let failed = 0;

  for (const target of selected) {
    const path = join(outDir, `${target.slug}.json`);

    if (!force && existsSync(path)) {
      const existing: unknown = JSON.parse(readFileSync(path, 'utf8'));
      const events = (existing as { events?: EmittedEvent[] }).events ?? [];
      console.log(`skip     ${target.slug.padEnd(28)} already captured (${events.length} events)`);
      skipped++;
      continue;
    }

    process.stdout.write(`capture  ${target.slug.padEnd(28)} `);
    try {
      const events = await captureOne(target);
      const runFailed = events.some((e) => e.type === 'run_failed');

      writeFileSync(
        path,
        `${JSON.stringify(
          {
            question: target.question,
            label: target.label,
            capturedAt: new Date().toISOString(),
            events,
          },
          null,
          2,
        )}\n`,
      );
      cpSync(path, join(uiDir, `${target.slug}.json`));

      console.log(describe(events));
      if (runFailed) {
        // Kept: a real failed run is the UI's error-state fixture and hard to produce on demand.
        console.log(
          `         ^ saved anyway — useful as an error-state fixture, but re-run ` +
            `with --force once quota recovers if you wanted a successful one`,
        );
        failed++;
      } else {
        captured++;
      }
    } catch (error) {
      console.log(`ERROR — ${error instanceof Error ? error.message : String(error)}`);
      failed++;
    }
  }

  console.log(`\n${captured} captured, ${skipped} skipped, ${failed} failed → ${outDir}`);
  if (captured === 0 && skipped === 0) {
    console.log('Is the API running? Start it with `pnpm start:dev`.');
    process.exitCode = 1;
  }
}

void main();
