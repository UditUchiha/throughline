import type { INestApplicationContext } from '@nestjs/common';
import { AgentGraphService } from '../../src/agent/agent-graph.service';
import type { EmittedAgentEvent } from '../../src/agent/events';
import type { GuardrailVerdict } from '../../src/guardrails/guardrail';
import { MEMORY_REPOSITORY } from '../../src/repositories/ports/tokens';
import type { MemoryRepository } from '../../src/repositories/ports/memory.repository';
import type { MemoryFunnel } from '../../src/memory/memory.types';
import { extraRetrievalRounds } from '../metrics/plan-quality';
import type {
  EvalQuestion,
  EvalRun,
  EvidenceRecord,
  GuardrailScore,
  MemoryActivity,
} from '../types';

/**
 * Runs one question through the real graph. No `sessionId` is passed, so each
 * question gets its own thread; long-term memory is handled by `MemoryProbe`.
 */

/**
 * Reads the memory funnel either side of a run. In `reset` mode (default) the
 * store is cleared between questions so `recall` cannot carry facts from one
 * question into the next; extraction still runs, so the funnel is measured, but
 * cross-question dedup is undercounted. `--memory=accumulate` measures that.
 */
export class MemoryProbe {
  constructor(
    private readonly facts: MemoryRepository,
    private readonly mode: 'reset' | 'accumulate',
  ) {}

  static from(app: INestApplicationContext, mode: 'reset' | 'accumulate'): MemoryProbe {
    return new MemoryProbe(app.get<MemoryRepository>(MEMORY_REPOSITORY), mode);
  }

  async before(): Promise<MemoryFunnel> {
    if (this.mode === 'reset') await this.clear();
    return this.facts.funnel();
  }

  async after(before: MemoryFunnel, recalledFacts: number): Promise<MemoryActivity> {
    const now = await this.facts.funnel();
    if (this.mode === 'reset') await this.clear();

    return {
      skippedNoSelfReference: now.skippedNoSelfReference - before.skippedNoSelfReference,
      proposed: now.proposed - before.proposed,
      droppedLowImportance: now.droppedLowImportance - before.droppedLowImportance,
      mergedDuplicate: now.mergedDuplicate - before.mergedDuplicate,
      stored: now.stored - before.stored,
      recalledFacts,
    };
  }

  private async clear(): Promise<void> {
    const all = await this.facts.all();
    if (all.length > 0) await this.facts.delete(all.map((fact) => fact.id));
  }
}

/** Long-term facts injected into this run — `session_turn` refs are short-term. */
function countRecalledFacts(events: EmittedAgentEvent[]): number {
  return events
    .filter((event) => event.type === 'memory_read')
    .flatMap((event) => event.refs)
    .filter((ref) => ref.kind !== 'session_turn').length;
}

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

export async function runAgentQuestion(
  app: INestApplicationContext,
  memory: MemoryProbe,
  question: EvalQuestion,
): Promise<EvalRun> {
  const graph = app.get(AgentGraphService);
  const funnelBefore = await memory.before();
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
      memory: await memory.after(funnelBefore, countRecalledFacts(result.events)),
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
      memory: await memory.after(funnelBefore, 0),
      guardrails: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
