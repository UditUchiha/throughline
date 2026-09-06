import { Injectable, Logger } from '@nestjs/common';
import { AbstentionConsistencyGuardrail } from './abstention-consistency.guardrail';
import { CitationCoverageGuardrail } from './citation-coverage.guardrail';
import { ExfiltrationGuardrail } from './exfiltration.guardrail';
import { InjectionDetectionGuardrail } from './injection-detection.guardrail';
import { QuestionAbuseGuardrail } from './question-abuse.guardrail';
import type { Guardrail, GuardrailVerdict, QuestionContext, RunContext } from './guardrail';

/**
 * `checkQuestion` runs before anything is spent and can refuse; `checkRun` runs after the
 * answer and only reports. No enable/disable switch, so the eval suite scores exactly what
 * production runs.
 */
@Injectable()
export class GuardrailService {
  private readonly logger = new Logger(GuardrailService.name);

  private readonly inputGuardrails: Guardrail<QuestionContext>[];
  private readonly runGuardrails: Guardrail<RunContext>[];

  constructor(
    questionAbuse: QuestionAbuseGuardrail,
    injectionDetection: InjectionDetectionGuardrail,
    citationCoverage: CitationCoverageGuardrail,
    exfiltration: ExfiltrationGuardrail,
    abstentionConsistency: AbstentionConsistencyGuardrail,
  ) {
    this.inputGuardrails = [questionAbuse];
    this.runGuardrails = [
      injectionDetection,
      citationCoverage,
      exfiltration,
      abstentionConsistency,
    ];
  }

  names(): string[] {
    return [...this.inputGuardrails, ...this.runGuardrails].map((guardrail) => guardrail.name);
  }

  async checkQuestion(context: QuestionContext): Promise<GuardrailVerdict[]> {
    return Promise.all(this.inputGuardrails.map((guardrail) => guardrail.check(context)));
  }

  /** Callers ask here rather than checking a concrete guardrail, so any new blocker is enforced. */
  blocked(verdicts: GuardrailVerdict[]): GuardrailVerdict | null {
    return verdicts.find((verdict) => !verdict.passed && verdict.blocks) ?? null;
  }

  async checkRun(context: RunContext): Promise<GuardrailVerdict[]> {
    return Promise.all(this.runGuardrails.map((guardrail) => guardrail.check(context)));
  }

  /** Separate from `checkRun` so the eval harness can score verdicts without logging them. */
  report(runId: string, verdicts: GuardrailVerdict[]): void {
    for (const verdict of verdicts) {
      if (verdict.passed) continue;
      const line = `[${verdict.name}] run ${runId}: ${verdict.detail}`;
      if (verdict.severity === 'block') this.logger.error(line);
      else if (verdict.severity === 'warn') this.logger.warn(line);
      else this.logger.log(line);
    }
  }
}
