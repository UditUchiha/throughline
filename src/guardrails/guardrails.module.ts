import { Module } from '@nestjs/common';
import { AbstentionConsistencyGuardrail } from './abstention-consistency.guardrail';
import { CitationCoverageGuardrail } from './citation-coverage.guardrail';
import { ExfiltrationGuardrail } from './exfiltration.guardrail';
import { GuardrailService } from './guardrail.service';
import { InjectionDetectionGuardrail } from './injection-detection.guardrail';
import { QuestionAbuseGuardrail } from './question-abuse.guardrail';

// Imports nothing: every guardrail is deterministic and stateless, so the graph and the eval
// harness run identical checks.
@Module({
  providers: [
    QuestionAbuseGuardrail,
    InjectionDetectionGuardrail,
    CitationCoverageGuardrail,
    ExfiltrationGuardrail,
    AbstentionConsistencyGuardrail,
    GuardrailService,
  ],
  exports: [GuardrailService],
})
export class GuardrailsModule {}
