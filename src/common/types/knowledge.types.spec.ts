import { CORPUS_SOURCES, isCorpusSource } from './knowledge.types';

describe('isCorpusSource', () => {
  it('accepts every declared source', () => {
    for (const source of CORPUS_SOURCES) {
      expect(isCorpusSource(source)).toBe(true);
    }
  });

  it('rejects a string that is not one', () => {
    // The realistic cases: a connector namespace, a plural, a different case.
    expect(isCorpusSource('slack')).toBe(false);
    expect(isCorpusSource('emails')).toBe(false);
    expect(isCorpusSource('Mail')).toBe(false);
    expect(isCorpusSource('')).toBe(false);
  });

  it('rejects non-strings, because a database column can hold anything', () => {
    // chunks.source is TEXT with no CHECK constraint.
    expect(isCorpusSource(null)).toBe(false);
    expect(isCorpusSource(undefined)).toBe(false);
    expect(isCorpusSource(1)).toBe(false);
    expect(isCorpusSource(['mail'])).toBe(false);
    expect(isCorpusSource({ source: 'mail' })).toBe(false);
  });

  it('narrows the type, so callers need no cast', () => {
    const value: unknown = 'chat';
    if (isCorpusSource(value)) {
      // Compiles only because the guard narrowed `unknown` to `CorpusSource`.
      const narrowed: 'mail' | 'chat' | 'notes' = value;
      expect(narrowed).toBe('chat');
    } else {
      throw new Error('guard should have accepted "chat"');
    }
  });

  it('still describes the corpus on disk', () => {
    // Must match the directories under corpus/generated.
    expect([...CORPUS_SOURCES]).toEqual(['mail', 'chat', 'notes']);
  });
});
