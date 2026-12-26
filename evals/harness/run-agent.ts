import type { INestApplicationContext } from '@nestjs/common';
import { AgentGraphService } from '../../src/agent/agent-graph.service';
import type { EmittedAgentEvent } from '../../src/agent/events';
import type { GuardrailVerdict } from '../../src/guardrails/guardrail';
import { extraRetrievalRounds } from '../metrics/plan-quality';
import type { EvalQuestion, EvalRun, EvidenceRecord, GuardrailScore } from '../types';

/**
 * Read off `tool_finished.error`: a sub-question's failed status never leaves the
 * graph. The registry makes the call unreachable, so the attempt is what's measured.
 */
function unknownToolCalls(events: EmittedAgentEvent[]): string[] {
  const attempted = events
    .filter((event) => event.type === 'tool_finished')
    .filter((event) => event.error?.startsWith('Unknown tool'))
    .map((event) => event.tool);
  return [...new Set(attempted)];
}

export function toGuardrailScores(verdicts: GuardrailVerdict[]): GuardrailScore[] {
  return verdicts.map((verdict) => ({
    name: verdict.name,
    stage: verdict.stage,
    passed: verdict.passed,
    findings: verdict.findings,
  }));
}

function modelsFrom(events: EmittedAgentEvent[]): string[] {
  for (const event of events) {
    if (event.type === 'run_finished') return event.models ?? [];
  }
  return [];
}

/** Runs one question through the real graph. No `sessionId`, so each gets its own thread. */
export async function runAgentQuestion(
  app: INestApplicationContext,
  question: EvalQuestion,
): Promise<EvalRun> {
  const graph = app.get(AgentGraphService);
  const started = Date.now();

  try {
    const result = await graph.run({ question: question.question });

    const evidence: EvidenceRecord[] = result.state.evidence.map((e) => ({
      evidenceId: e.evidenceId,
      docId: e.docId,
      source: e.source,
      title: e.title,
      distance: e.distance,
      tool: e.tool,
      text: e.text,
    }));

    return {
      questionId: question.id,
      mode: 'agent',
      question: question.question,
      runId: result.runId,
      answerText: result.answer.text,
      abstained: result.answer.abstained,
      citations: result.answer.citations,
      evidence,
      subQuestions: result.state.subQuestions.map((sq) => ({
        id: sq.id,
        text: sq.text,
        tool: sq.tool,
        status: sq.status,
      })),
      hops: extraRetrievalRounds(result.state.subQuestions),
      toolsUsed: [...new Set(result.state.subQuestions.map((sq) => sq.tool))],
      unknownToolCalls: unknownToolCalls(result.events),
      latencyMs: result.latencyMs,
      costUsd: result.costUsd,
      usage: result.usage,
      models: modelsFrom(result.events),
      guardrails: toGuardrailScores(result.guardrails),
      error: null,
    };
  } catch (error) {
    // A thrown run scores zero; dropping it would shrink the denominator.
    return {
      questionId: question.id,
      mode: 'agent',
      question: question.question,
      runId: '',
      answerText: '',
      abstained: false,
      citations: [],
      evidence: [],
      subQuestions: [],
      hops: 0,
      toolsUsed: [],
      unknownToolCalls: [],
      latencyMs: Date.now() - started,
      costUsd: 0,
      usage: { inputTokens: 0, outputTokens: 0 },
      models: [],
      guardrails: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
