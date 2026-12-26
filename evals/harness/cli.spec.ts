import { parseEvalArgs } from './cli';
import { flagChoice, flagInt, flagValue } from './flags';

describe('parseEvalArgs', () => {
  it('does not leak a question filter into the next call', () => {
    // A shallow copy of DEFAULTS would share the `only` array across calls.
    expect(parseEvalArgs(['--only=q.one']).only).toEqual(['q.one']);
    expect(parseEvalArgs([]).only).toEqual([]);
  });

  describe('default results destination', () => {
    // `writeResults` replaces a mode wholesale, so a narrowed run must not write
    // the canonical file.
    it('lets only a full pass write the canonical file', () => {
      expect(parseEvalArgs([]).out).toBe('./evals/results-latest.json');
      expect(parseEvalArgs(['--subset=full']).out).toBe('./evals/results-latest.json');
    });

    it('keeps another corpus out of the canonical file', () => {
      expect(parseEvalArgs(['--corpus=evals/bench/dev']).out).toBe('evals/bench/dev/results.json');
    });

    it('sends the PR subset to its own file', () => {
      expect(parseEvalArgs(['--subset=pr']).out).toBe('./evals/results-pr-subset.json');
    });

    it.each([['--only=q.one'], ['--category=temporal'], ['--limit=3']])(
      'sends %s to the partial file',
      (flag) => {
        expect(parseEvalArgs([flag]).out).toBe('./evals/results-partial.json');
      },
    );

    it('honours --out whichever side of the narrowing flag it appears', () => {
      expect(parseEvalArgs(['--out=./x.json', '--subset=pr']).out).toBe('./x.json');
      expect(parseEvalArgs(['--subset=pr', '--out=./x.json']).out).toBe('./x.json');
    });
  });

  it('rejects an unknown flag rather than ignoring it', () => {
    expect(() => parseEvalArgs(['--subst=pr'])).toThrow(/Unknown flag/);
  });
});

describe('flags', () => {
  it('rejects a flag written without =, instead of silently defaulting', () => {
    expect(() => flagValue(['--mode', 'single-shot'], '--mode', 'agent')).toThrow(
      /--mode needs a value/,
    );
    expect(() => flagInt(['--limit', '5'], '--limit', 0)).toThrow(/--limit needs a value/);
  });

  it('rejects a malformed integer rather than turning it into the default', () => {
    expect(() => flagInt(['--limit=abc'], '--limit', 0)).toThrow(/non-negative integer/);
    expect(() => flagInt(['--limit=-2'], '--limit', 0)).toThrow(/non-negative integer/);
    expect(flagInt(['--limit=5'], '--limit', 0)).toBe(5);
    expect(flagInt([], '--limit', 0)).toBe(0);
  });

  it('rejects a value outside the known set rather than casting to it', () => {
    expect(() => flagChoice(['--mode=agnet'], '--mode', ['agent', 'single-shot'], 'agent')).toThrow(
      /must be one of agent, single-shot/,
    );
    expect(flagChoice(['--mode=single-shot'], '--mode', ['agent', 'single-shot'], 'agent')).toBe(
      'single-shot',
    );
  });

  it('rejects an empty value', () => {
    expect(() => flagValue(['--results='], '--results', './x.json')).toThrow(/empty value/);
  });
});
