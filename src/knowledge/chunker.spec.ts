import { chunkText } from './chunker';

// The current corpus never splits (every document fits one window), so these pin the chunker directly.
describe('chunkText', () => {
  const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');

  it('counts words, not characters', () => {
    expect(chunkText(words(10), 5, 0)).toEqual(['w0 w1 w2 w3 w4', 'w5 w6 w7 w8 w9']);
  });

  it('returns a document shorter than the window as a single chunk', () => {
    expect(chunkText('a short note', 700, 100)).toEqual(['a short note']);
  });

  it('returns nothing for text with no words rather than one empty chunk', () => {
    expect(chunkText('', 10, 2)).toEqual([]);
    expect(chunkText('   \n\t  ', 10, 2)).toEqual([]);
  });

  it('overlaps consecutive windows by chunkOverlap words', () => {
    const chunks = chunkText(words(10), 5, 2);

    // step = 5 - 2 = 3, so windows start at 0, 3, 6 and the last one is short.
    expect(chunks).toEqual(['w0 w1 w2 w3 w4', 'w3 w4 w5 w6 w7', 'w6 w7 w8 w9']);
    expect(chunks[0].split(' ').slice(-2)).toEqual(chunks[1].split(' ').slice(0, 2));
  });

  it('terminates when overlap is greater than or equal to the window', () => {
    // Without the `Math.max(..., 1)` step guard this hangs boot.
    expect(chunkText(words(6), 3, 3)).toEqual(['w0 w1 w2', 'w1 w2 w3', 'w2 w3 w4', 'w3 w4 w5']);
    expect(chunkText(words(4), 2, 9)).toHaveLength(3);
  });

  it('normalises runs of whitespace, so a chunk is words joined by single spaces', () => {
    expect(chunkText('one\n\ntwo\t three   four', 2, 0)).toEqual(['one two', 'three four']);
  });

  it('emits no trailing chunk that repeats only text already covered', () => {
    expect(chunkText(words(6), 4, 2)).toEqual(['w0 w1 w2 w3', 'w2 w3 w4 w5']);
  });
});
