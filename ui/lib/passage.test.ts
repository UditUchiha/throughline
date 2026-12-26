import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { answerParts, cleanPassage, displayTitle, splitPassage, supportingUnit } from './passage';

const CHAT = {
  source: 'chat',
  title: '#eng-helios — 2026-02-18',
  text:
    '# #eng-helios — 2026-02-18 Ravi Anand: Hey team, where are we tracking for the launch? ' +
    'Amara Chen: Bad news on that front. The billing migration failed load testing at 4x expected volume. ' +
    'Ben Holt: Oof. Is that going to impact the target date?',
};

describe('displayTitle', () => {
  it('turns a trailing ISO date into a readable one', () => {
    expect(displayTitle('#eng-helios — 2026-02-18')).toBe('#eng-helios, 18 Feb 2026');
  });

  it('leaves titles without a date alone', () => {
    expect(displayTitle('Postmortem: Helios load-test failure')).toBe(
      'Postmortem: Helios load-test failure',
    );
  });
});

describe('cleanPassage', () => {
  it('drops the repeated title, inline headings and wiki-link brackets', () => {
    const text = '# Company values At [[Lumen Labs]], we ship. # Attendees - List everyone';
    expect(cleanPassage(text, 'Company values')).toBe(
      'At Lumen Labs, we ship. Attendees - List everyone',
    );
  });
});

describe('splitPassage', () => {
  it('splits a chat log into speaker turns', () => {
    const units = splitPassage(CHAT);
    expect(units.map((unit) => unit.speaker)).toEqual(['Ravi Anand', 'Amara Chen', 'Ben Holt']);
    expect(units[1].text).toMatch(/^Bad news/);
  });

  it('splits prose into sentences', () => {
    const units = splitPassage({
      source: 'notes',
      title: 'T',
      text: '# T First one. Second one here.',
    });
    expect(units.map((unit) => unit.text)).toEqual(['First one.', 'Second one here.']);
  });
});

describe('answerParts', () => {
  const cited = (text: string) =>
    answerParts(text)
      .flat()
      .filter((part) => part.markers.length > 0);

  it('gives each marker the claim right before it, not the whole sentence', () => {
    const parts = cited(
      'The board met. The old date could not be met [1], and Priya Raman approved the new launch date [3][4].',
    );
    expect(parts.map(({ text, markers }) => ({ text, markers }))).toEqual([
      { text: 'The old date could not be met', markers: [1] },
      { text: 'and Priya Raman approved the new launch date', markers: [3, 4] },
    ]);
  });

  it('gives a marker after the full stop to the sentence it follows', () => {
    const parts = cited('Amara owns the migration. [1] The bug was a connection leak. [2]');
    expect(parts.map((part) => part.claim)).toEqual([
      'Amara owns the migration.',
      'The bug was a connection leak.',
    ]);
  });

  it('reads a claim of a word or two with the sentence it sits in', () => {
    const parts = cited('The launch slipped to April [1], as agreed [2], [3].');
    expect(parts[1].claim).toBe('The launch slipped to April, as agreed');
    expect(parts[2]).toMatchObject({ text: '', markers: [3] });
    expect(parts[2].claim).toContain('The launch slipped to April');
  });

  it('starts a new claim at each list item', () => {
    expect(cited('Two causes:\n- a connection leak [1]\n- a late certificate [2]')).toMatchObject([
      { text: 'a connection leak', markers: [1] },
      { text: 'a late certificate', markers: [2] },
    ]);
  });

  it('loses nothing from the recorded answers', () => {
    const folder = '../fixtures/runs';
    for (const file of readdirSync(folder)) {
      const { events } = JSON.parse(readFileSync(`${folder}/${file}`, 'utf8')) as {
        events: { type: string; answer?: { text: string } }[];
      };
      const text = events.find((event) => event.type === 'run_finished')?.answer?.text ?? '';
      const rebuilt = answerParts(text).map((parts) =>
        parts.map((part) => part.text + part.markers.map((marker) => `[${marker}]`).join('')),
      );
      const flat = (value: string) => value.replace(/\s+/g, '');
      expect(flat(rebuilt.flat().join('')), file).toBe(flat(text));
    }
  });
});

describe('supportingUnit', () => {
  it('points at the turn that says what the answer claims', () => {
    expect(supportingUnit(splitPassage(CHAT), 'It failed load testing')).toBe(1);
  });

  it('finds nothing when nothing overlaps enough', () => {
    expect(supportingUnit(splitPassage(CHAT), 'Lisbon offsite dates.')).toBeNull();
  });
});
