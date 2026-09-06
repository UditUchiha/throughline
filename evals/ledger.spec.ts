import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEvalLedger } from './ledger';

describe('loadEvalLedger — absentTerms', () => {
  it('accepts the committed answer key', () => {
    expect(() => loadEvalLedger('./corpus')).not.toThrow();
  });

  describe('on a corpus that mentions the "absent" entity', () => {
    let dir: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'ledger-'));
      mkdirSync(join(dir, 'ledger'));
      mkdirSync(join(dir, 'generated', 'chat'), { recursive: true });
      writeFileSync(join(dir, 'ledger', 'facts.yaml'), 'facts: []\n');
      writeFileSync(join(dir, 'ledger', 'documents.yaml'), 'mail: []\nchat: []\nnotes: []\n');
      writeFileSync(
        join(dir, 'questions.yaml'),
        [
          'questions:',
          '  - id: q.unknown-vendor',
          '    question: "What is our contract with Acme Corp?"',
          '    category: unanswerable',
          '    expectedAbstention: true',
          '    absentTerms: [Acme]',
          '    referenceAnswer: "Never mentioned."',
          '',
        ].join('\n'),
      );
    });

    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('refuses to load, naming the question and the term', () => {
      // A filler document mentioning the term makes the question answerable.
      writeFileSync(join(dir, 'generated', 'chat', 'sales.md'), 'Any news on the ACME trial?');
      expect(() => loadEvalLedger(dir)).toThrow(/q\.unknown-vendor relies on "Acme"/);
    });

    it('loads when the term really is absent', () => {
      writeFileSync(join(dir, 'generated', 'chat', 'sales.md'), 'Pipeline looks quiet.');
      expect(loadEvalLedger(dir).questions[0].id).toBe('q.unknown-vendor');
    });
  });
});
