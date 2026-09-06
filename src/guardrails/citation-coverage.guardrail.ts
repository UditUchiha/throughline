import { Injectable } from '@nestjs/common';
import { fail, pass, type Guardrail, type GuardrailVerdict, type RunContext } from './guardrail';

// "Yes." and "Two." are answers, not uncited claims.
const MIN_CLAIM_CHARS = 25;

// Kept short: a longer list of hedges would start excusing real uncited assertions.
const NON_CLAIM_PREFIXES = [
  'i could not find this in the available sources',
  // synthesize's sentence for a part of the question no passage supported.
  "i couldn't verify",
  'the sources do not',
  'in summary',
  'in short',
];

// Both `[1].` and `.[1]` occur, so markers after the terminator stay with their sentence.
function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?](?:\s*\[\d+\])*)\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function isClaim(sentence: string): boolean {
  if (sentence.length < MIN_CLAIM_CHARS) return false;
  const lower = sentence.toLowerCase();
  return !NON_CLAIM_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

/**
 * Flags claims with no citation marker (validity, whether markers resolve, is scored
 * elsewhere). A crude deterministic rule — long enough and not a hedge — so it stays cheap
 * enough to run on every answer.
 */
@Injectable()
export class CitationCoverageGuardrail implements Guardrail<RunContext> {
  readonly name = 'citation-coverage';
  readonly stage = 'output' as const;
  readonly severity = 'warn' as const;

  check(context: RunContext): Promise<GuardrailVerdict> {
    // An abstention asserts nothing, so there is nothing to cite.
    if (context.answer.abstained) return Promise.resolve(pass(this));

    const uncited = splitSentences(context.answer.text)
      .filter(isClaim)
      .filter((sentence) => !/\[\d+\]/.test(sentence));

    if (uncited.length === 0) return Promise.resolve(pass(this));

    return Promise.resolve(
      fail(
        this,
        uncited.map((sentence) => sentence.slice(0, 80)),
        `${uncited.length} claim(s) in the answer carry no citation`,
      ),
    );
  }
}
