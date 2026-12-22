import { describe, expect, it } from 'vitest';
import { sourcesSentence } from './sources';

describe('sourcesSentence', () => {
  it('counts documents and names connectors', () => {
    expect(
      sourcesSentence({
        sources: [
          { source: 'mail', documents: 83 },
          { source: 'notes', documents: 1 },
        ],
        connectors: [{ name: 'obsidian', source: 'notes', tools: [], sample: true }],
      }),
    ).toBe('It can search 83 emails, 1 note and the Obsidian connector.');
  });

  it('still says what is searched when the list did not load', () => {
    expect(sourcesSentence('failed')).toBe('It can search email, chat and notes.');
  });
});
