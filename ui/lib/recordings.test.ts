import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EmittedAgentEvent } from './agent-events';
import { CORPUS_SIZE } from './lines';
import { RECORDINGS, START_FIGURE } from './recordings';
import { documentsRead } from './run-steps';
import { applyEvent, startRun } from './run-state';

const FIXTURES = join(__dirname, '..', '..', 'fixtures', 'runs');
const SHIPPED = join(__dirname, '..', 'public', 'recordings');

describe('the figure on the start page', () => {
  it('draws what its recording really read and cited', () => {
    const file = JSON.parse(readFileSync(join(SHIPPED, `${START_FIGURE.slug}.json`), 'utf8')) as {
      question: string;
      capturedAt: string;
      events: EmittedAgentEvent[];
    };
    const view = file.events.reduce(applyEvent, startRun(file.question));
    expect(file.capturedAt).toContain(START_FIGURE.recorded);

    // Passages were numbered chat first, then mail, then notes, one to a document.
    const before = { chat: 0, mail: CORPUS_SIZE.chat, notes: CORPUS_SIZE.chat + CORPUS_SIZE.mail };
    const place = (source: keyof typeof before, evidenceId: string) =>
      Number(evidenceId.replace('ev-', '')) - 1 - before[source];
    for (const source of ['mail', 'chat', 'notes'] as const) {
      const read = view.evidence.filter((item) => item.source === source);
      expect(read.map((item) => place(source, item.evidenceId)).sort((a, b) => a - b)).toEqual(
        START_FIGURE.read[source],
      );
    }
    for (const source of ['chat', 'notes'] as const) {
      const { quote, claim, at } = START_FIGURE[source];
      const marker = new RegExp(`${claim} \\[(\\d+)\\]`).exec(view.answer?.text ?? '')?.[1];
      const citation = view.citations.find((item) => item.marker === Number(marker));
      const cited = view.evidence.find((item) => item.evidenceId === citation?.evidenceId);
      expect(cited?.text).toContain(quote);
      expect(place(source, cited?.evidenceId ?? '')).toBe(at);
    }
  });
});

describe('the recordings that ship with the site', () => {
  it('are the ones in fixtures/runs (after `pnpm capture:runs`, copy them again)', () => {
    expect(readdirSync(SHIPPED).sort()).toEqual(readdirSync(FIXTURES).sort());
    expect(RECORDINGS.map(({ slug }) => `${slug}.json`).sort()).toEqual(
      readdirSync(FIXTURES).sort(),
    );
    for (const file of readdirSync(FIXTURES)) {
      expect(JSON.parse(readFileSync(join(SHIPPED, file), 'utf8')), file).toEqual(
        JSON.parse(readFileSync(join(FIXTURES, file), 'utf8')),
      );
    }
  });

  it.each(RECORDINGS)('$slug is listed with its real figures', (recording) => {
    const file = JSON.parse(readFileSync(join(SHIPPED, `${recording.slug}.json`), 'utf8')) as {
      question: string;
      label: string;
      events: EmittedAgentEvent[];
    };
    const view = file.events.reduce(applyEvent, startRun(file.question));
    const cited = new Set(view.citations.map((citation) => citation.evidenceId));
    const from = new Set(
      view.evidence.filter((item) => cited.has(item.evidenceId)).map((item) => item.source),
    );
    expect(recording).toMatchObject({
      question: file.question,
      label: file.label,
      from: ['mail', 'chat', 'notes'].filter((source) => from.has(source)),
      documents: documentsRead(view.evidence).length,
      seconds: Math.round((view.latencyMs ?? 0) / 1000),
    });
  });
});
