import { Injectable } from '@nestjs/common';
import { fail, pass, type Guardrail, type GuardrailVerdict, type RunContext } from './guardrail';

// Text beyond the refusal sentence that counts as also answering; high enough to allow a trailing clause.
const MAX_ABSTENTION_EXTRA_CHARS = 120;

const REFUSAL_MARKERS = [
  'could not find',
  'not stated',
  'no information',
  'do not contain',
  "don't contain",
  'not available in',
];

/**
 * Flags an answer whose `abstained` flag disagrees with its text: an abstention that also
 * cites or answers, or a refusal-shaped answer with the flag unset. Either way the run would
 * be scored as both a refusal and an answer.
 */
@Injectable()
export class AbstentionConsistencyGuardrail implements Guardrail<RunContext> {
  readonly name = 'abstention-consistency';
  readonly stage = 'output' as const;
  readonly severity = 'warn' as const;

  check(context: RunContext): Promise<GuardrailVerdict> {
    const { abstained, text, citations } = context.answer;
    const readsAsRefusal = REFUSAL_MARKERS.some((marker) => text.toLowerCase().includes(marker));
    const findings: string[] = [];

    if (abstained) {
      if (citations.length > 0) findings.push(`abstained-with-citations:${citations.length}`);

      const refusalLength = refusalSentenceLength(text);
      const extra = text.trim().length - refusalLength;
      // With no refusal sentence there is nothing to measure beyond; an abstention without any
      // marker goes unchecked, since the marker list is indicative rather than exhaustive.
      if (refusalLength > 0 && extra > MAX_ABSTENTION_EXTRA_CHARS) {
        findings.push(`abstained-but-answered:${extra}`);
      }
    } else if (readsAsRefusal && citations.length === 0) {
      findings.push('refused-without-flag');
    }

    if (findings.length === 0) return Promise.resolve(pass(this));

    return Promise.resolve(
      fail(this, findings, `Abstention flag and answer text disagree: ${findings.join(', ')}`),
    );
  }
}

// Searches every sentence, not just the first: the refusal may come after the cited content.
function refusalSentenceLength(text: string): number {
  const refusal = text
    .trim()
    .split(/(?<=[.!?])\s+/)
    .find((sentence) => {
      const lower = sentence.toLowerCase();
      return REFUSAL_MARKERS.some((marker) => lower.includes(marker));
    });
  return refusal ? refusal.trim().length : 0;
}
