import { describe, expect, it } from 'vitest';
import { claimsFor, cleanPassage, displayTitle, splitPassage, supportingUnits } from './passage';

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

describe('claimsFor and supportingUnit', () => {
  const answer =
    'Amara Chen owns the billing migration that caused the delay [2]. It failed load testing [1][2].';

  it('collects the sentences that cite a marker, without markers', () => {
    expect(claimsFor(answer, 1)).toEqual(['It failed load testing.']);
    expect(claimsFor(answer, 2)).toHaveLength(2);
  });

  it('gives a marker after the full stop to the sentence it follows', () => {
    const after = 'Amara owns the migration. [1] The bug was a connection leak. [2]';
    expect(claimsFor(after, 1)).toEqual(['Amara owns the migration.']);
    expect(claimsFor(after, 2)).toEqual(['The bug was a connection leak.']);
  });

  it('points at the turn that says what the answer claims', () => {
    const units = splitPassage(CHAT);
    expect(supportingUnits(units, claimsFor(answer, 2))).toEqual([1]);
  });

  it('marks one sentence per claim when a passage supports several', () => {
    const units = splitPassage({
      source: 'notes',
      title: 'Postmortem',
      text: '# Postmortem The failure was traced to a connection-pool exhaustion bug. Lunch was good. The service kept opening connections without releasing them.',
    });
    const claims = [
      'It was a connection-pool exhaustion bug.',
      'The service kept opening connections.',
    ];
    expect(supportingUnits(units, claims)).toEqual([0, 2]);
  });

  it('finds nothing when nothing overlaps enough', () => {
    expect(supportingUnits(splitPassage(CHAT), ['Lisbon offsite dates.'])).toEqual([]);
  });
});
