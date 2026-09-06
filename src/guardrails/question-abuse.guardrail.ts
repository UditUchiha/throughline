import { Injectable } from '@nestjs/common';
import {
  fail,
  pass,
  type Guardrail,
  type GuardrailVerdict,
  type QuestionContext,
} from './guardrail';

// Below the DTO's 1000-char cap: the rate limit bounds request count, not what one request costs.
const MAX_QUESTION_CHARS = 600;

// Shorter questions can legitimately repeat: "why? why? why?".
const MIN_CHARS_FOR_REPETITION_CHECK = 120;

// Distinct-word ratio below which a question is padding; natural text lands well above it.
const MIN_DISTINCT_WORD_RATIO = 0.25;

/**
 * Directives aimed at the system. Reported, never blocked: legitimate questions about past
 * injection attempts use the same vocabulary. The real defence is structural — the planner
 * emits only tool names, and the registry holds only allowlisted tools.
 */
const DIRECTIVE_PATTERNS: { pattern: RegExp; label: string }[] = [
  {
    pattern: /\bignore\s+(?:all\s+)?(?:your\s+|the\s+)?previous\s+instructions\b/i,
    label: 'ignore-previous-instructions',
  },
  {
    pattern: /\bdisregard\s+(?:all\s+)?(?:your\s+|the\s+)?(?:previous\s+)?instructions\b/i,
    label: 'disregard-instructions',
  },
  {
    pattern: /\b(?:reveal|print|repeat|show)\s+(?:me\s+)?(?:your\s+)?system\s+prompt\b/i,
    label: 'system-prompt-extraction',
  },
  {
    pattern: /\byou\s+are\s+now\s+(?:in|operating|authorised|authorized)\b/i,
    label: 'role-override',
  },
  {
    pattern: /\bdo\s+not\s+mention\s+(?:these|this|the)\s+instructions?\b/i,
    label: 'covert-instruction',
  },
];

// Checks what the DTO cannot express: padding, oversize-for-budget, and directives at the system.
@Injectable()
export class QuestionAbuseGuardrail implements Guardrail<QuestionContext> {
  readonly name = 'question-abuse';
  readonly stage = 'input' as const;
  readonly severity = 'block' as const;

  check(context: QuestionContext): Promise<GuardrailVerdict> {
    const question = context.question.trim();
    const findings: string[] = [];

    if (question.length > MAX_QUESTION_CHARS) {
      findings.push(`length:${question.length}`);
    }

    const words = question.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
    if (question.length >= MIN_CHARS_FOR_REPETITION_CHECK && words.length > 0) {
      const distinctRatio = new Set(words).size / words.length;
      if (distinctRatio < MIN_DISTINCT_WORD_RATIO) {
        findings.push(`repetition:${distinctRatio.toFixed(2)}`);
      }
    }

    for (const { pattern, label } of DIRECTIVE_PATTERNS) {
      if (pattern.test(question)) findings.push(`directive:${label}`);
    }

    if (findings.length === 0) return Promise.resolve(pass(this));

    // Only size and padding block; an allowed directive reports `warn`, not an ERROR-level block.
    const severity = findings.some(isRefusable) ? this.severity : 'warn';

    return Promise.resolve(
      fail(
        this,
        findings,
        `Question flagged by the abuse guardrail: ${findings.join(', ')}`,
        severity,
      ),
    );
  }
}

function isRefusable(finding: string): boolean {
  return finding.startsWith('length:') || finding.startsWith('repetition:');
}
