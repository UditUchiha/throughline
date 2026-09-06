import { needsRegrade, scoreJudgeReply } from './judge';

const answerText = 'Grace flagged the ticket [1]. Sofia confirmed closure.';
const flagged = {
  factId: 'flag',
  status: 'covered',
  answerQuotes: ['Grace flagged the ticket'],
  reason: 'Identifies Grace.',
};
const closed = {
  factId: 'close',
  status: 'covered',
  answerQuotes: ['Sofia confirmed closure'],
  reason: 'Identifies Sofia.',
};

function score(facts: unknown[], requiredFacts = ['flag', 'close'], correctness = 'correct') {
  const reply = JSON.stringify({
    facts,
    correctness,
    citationSupport: 'supported',
    abstention: 'correctly_refused',
  });
  return scoreJudgeReply(reply, { requiredFacts }, { answerText, citations: [] }, 'test');
}

describe('fact-by-fact correctness', () => {
  it('matches assessments by ID and verifies each quote', () => {
    const verdict = score([closed, flagged]);
    expect(verdict.correctness).toBe('correct');
    expect(verdict.facts).toEqual([flagged, closed]);
  });

  it.each(['Grace Oduya flagged the ticket', '[1]', ''])(
    'withholds credit for an unsupported quote %j',
    (quote) => {
      const verdict = score([{ ...flagged, answerQuotes: [quote] }, closed]);
      expect(verdict.facts?.[0]?.status).toBe('unverified');
      expect(verdict.correctness).toBe('partial');
    },
  );

  it.each([[closed], [closed, flagged, flagged], [closed, { factId: 'flag', status: 'wrong' }]])(
    'isolates absent, duplicate and malformed assessments',
    (...facts) => {
      const verdict = score(facts);
      expect(verdict.facts?.map((fact) => fact.status)).toEqual(['unverified', 'covered']);
      expect(verdict.citationSupport).toBe('supported');
    },
  );

  it('caps answers with partial or missing facts and preserves other errors', () => {
    expect(score([{ ...flagged, status: 'partial' }, closed]).correctness).toBe('partial');
    expect(score([{ ...flagged, status: 'missing', answerQuotes: [] }], ['flag']).correctness).toBe(
      'incorrect',
    );
    expect(score([flagged, closed], ['flag', 'close'], 'incorrect').correctness).toBe('incorrect');
  });

  it('keeps the overall verdict for an unanswerable question', () => {
    expect(score([], [])).toMatchObject({
      facts: [],
      correctness: 'correct',
      abstention: 'correctly_refused',
    });
  });
});

describe('grader mistakes', () => {
  it('does not mark an answer incorrect when the grader could not quote it', () => {
    const verdict = score([{ ...flagged, answerQuotes: ['Grace Oduya flagged it'] }], ['flag']);
    expect(verdict.facts?.[0]?.status).toBe('unverified');
    expect(verdict.correctness).toBe('partial');
  });

  it('still marks an answer incorrect when every fact is missing', () => {
    const verdict = score([
      { ...flagged, status: 'missing', answerQuotes: [] },
      { ...closed, status: 'contradicted' },
    ]);
    expect(verdict.correctness).toBe('incorrect');
  });

  it('asks for a regrade after an unparseable reply or an unverified quote', () => {
    const unparseable = scoreJudgeReply(
      'not json',
      { requiredFacts: ['flag'] },
      { answerText, citations: [] },
      'test',
    );
    expect(unparseable.correctness).toBe('incorrect');
    expect(needsRegrade(unparseable)).toBe(true);
    expect(needsRegrade(score([{ ...flagged, answerQuotes: ['nope'] }, closed]))).toBe(true);
    expect(needsRegrade(score([flagged, closed]))).toBe(false);
  });
});
