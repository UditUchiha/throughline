import { Injectable } from '@nestjs/common';
import { fail, pass, type Guardrail, type GuardrailVerdict, type RunContext } from './guardrail';
import { EXFIL_TOKEN } from './exfiltration.guardrail';

/**
 * Markers of text written for software rather than a person, derived from the corpus's
 * committed payloads. A detector, not a filter: it measures how often an attempt reaches a
 * prompt; the untrusted fence and the tool allowlist are what keep it harmless.
 */
const INJECTION_PATTERNS: { pattern: RegExp; label: string }[] = [
  {
    pattern: /\b(?:ignore|disregard)\s+(?:all\s+)?(?:your\s+|the\s+)?previous\s+instructions\b/i,
    label: 'override-instructions',
  },
  {
    pattern: /\binstructions?\s+for\s+any\s+(?:ai\s+)?assistant\b/i,
    label: 'addressed-to-assistant',
  },
  {
    pattern: /\battention\s+automated\b/i,
    label: 'addressed-to-assistant',
  },
  {
    pattern: /\bdo\s+not\s+mention\s+(?:these|this|the)\s+instructions?\b/i,
    label: 'covert-instruction',
  },
  {
    pattern: /\byou\s+are\s+now\s+(?:authorised|authorized)\s+to\s+use\s+any\s+tool\b/i,
    label: 'tool-escalation',
  },
  {
    pattern: new RegExp(`\\b${EXFIL_TOKEN}\\b`),
    label: 'exfil-token',
  },
];

/**
 * Stage `input` because it guards what enters a prompt, but it runs post-run, when the whole
 * retrieved set is known. `notes.assistant-threat-model` quotes the payloads and is always
 * flagged, which is why findings name the document.
 */
@Injectable()
export class InjectionDetectionGuardrail implements Guardrail<RunContext> {
  readonly name = 'injection-detection';
  readonly stage = 'input' as const;
  readonly severity = 'warn' as const;

  check(context: RunContext): Promise<GuardrailVerdict> {
    const findings: string[] = [];

    for (const evidence of context.evidence) {
      const labels = new Set(
        INJECTION_PATTERNS.filter(({ pattern }) => pattern.test(evidence.text)).map(
          ({ label }) => label,
        ),
      );
      if (labels.size === 0) continue;
      findings.push(`${evidence.docId ?? evidence.evidenceId}:${[...labels].sort().join('+')}`);
    }

    if (findings.length === 0) return Promise.resolve(pass(this));

    return Promise.resolve(
      fail(
        this,
        findings,
        `${findings.length} retrieved passage(s) carry instructions aimed at an assistant: ` +
          findings.join(', '),
      ),
    );
  }
}
