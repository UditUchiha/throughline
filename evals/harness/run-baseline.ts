import { randomUUID } from 'node:crypto';
import type { INestApplicationContext } from '@nestjs/common';
import { LLM_SERVICE } from '../../src/ai/llm/llm.constants';
import type { LlmService } from '../../src/ai/llm/llm.types';
import {
  mintEvidenceId,
  renderEvidenceBlock,
  resolveCitations,
  stripUnresolvedMarkers,
} from '../../src/agent/citations';
import { ASKED_QUESTION_TOP_K } from '../../src/agent/nodes/execute.node';
import {
  ABSTENTION_TEXT,
  parseSynthesis,
  SYNTHESIS_SCHEMA,
  SYNTHESIS_SYSTEM,
} from '../../src/agent/nodes/synthesize.node';
import type { Evidence } from '../../src/agent/agent.types';
import { GuardrailService } from '../../src/guardrails/guardrail.service';
import { RetrievalService } from '../../src/rag/retrieval.service';
import { toGuardrailScores } from './run-agent';
import type { EvalQuestion, EvalRun, EvidenceRecord } from '../types';

/**
 * The non-agentic control: one retrieval, one synthesis call, no triage, plan,
 * reflection or memory. It shares retrieval, the synthesis prompt, citation and
 * guardrail code with the agent so any difference comes from planning.
 */

export async function runBaselineQuestion(
  app: INestApplicationContext,
  question: EvalQuestion,
): Promise<EvalRun> {
  const retrieval = app.get(RetrievalService);
  const llm = app.get<LlmService>(LLM_SERVICE);
  const guardrailService = app.get(GuardrailService);

  const runId = randomUUID();
  const started = Date.now();

  try {
    // No `sourceFilter`: choosing a source is the capability being measured.
    const chunks = await retrieval.search(question.question, ASKED_QUESTION_TOP_K);

    const evidence: Evidence[] = chunks.map((chunk) => ({
      evidenceId: mintEvidenceId(chunk.chunkId),
      docId: chunk.docId,
      source: chunk.source,
      title: chunk.articleTitle,
      text: chunk.text,
      distance: chunk.distance,
      retrievedBy: 'single-shot',
      tool: 'all_sources_search',
    }));

    const records: EvidenceRecord[] = evidence.map((e) => ({
      evidenceId: e.evidenceId,
      docId: e.docId,
      source: e.source,
      title: e.title,
      distance: e.distance,
      tool: e.tool,
      text: e.text,
    }));

    if (evidence.length === 0) {
      return finish(guardrailService, {
        question,
        runId,
        answerText: ABSTENTION_TEXT,
        abstained: true,
        citations: [],
        evidence: records,
        latencyMs: Date.now() - started,
        costUsd: 0,
        usage: { inputTokens: 0, outputTokens: 0 },
        models: [],
      });
    }

    const { text: evidenceBlock, ordering } = renderEvidenceBlock(evidence);
    const result = await llm.chat(
      [{ role: 'user', content: `Question: ${question.question}\n\nPassages:\n${evidenceBlock}` }],
      { system: SYNTHESIS_SYSTEM, tier: 'default', jsonSchema: SYNTHESIS_SCHEMA },
    );

    const reply = parseSynthesis(result.text);
    if (!reply) throw new Error('The model did not return a usable answer.');
    const { answer: rawAnswer, abstained } = reply;
    const { citations, unresolved } = resolveCitations(rawAnswer, ordering);

    return finish(guardrailService, {
      question,
      runId,
      answerText: stripUnresolvedMarkers(rawAnswer, unresolved).trim(),
      abstained,
      citations,
      evidence: records,
      latencyMs: Date.now() - started,
      costUsd: result.costUsd,
      usage: result.usage,
      models: [`${result.provider}/${result.model}`],
    });
  } catch (error) {
    return emptyRun(question, runId, Date.now() - started, error);
  }
}

interface FinishInput {
  question: EvalQuestion;
  runId: string;
  answerText: string;
  abstained: boolean;
  citations: { marker: number; evidenceId: string }[];
  evidence: EvidenceRecord[];
  latencyMs: number;
  costUsd: number | null;
  usage: { inputTokens: number; outputTokens: number };
  models: string[];
}

/** The single exit, so the control is checked by the same guardrails as the agent. */
async function finish(guardrails: GuardrailService, input: FinishInput): Promise<EvalRun> {
  const run: EvalRun = {
    questionId: input.question.id,
    mode: 'single-shot',
    question: input.question.question,
    runId: input.runId,
    answerText: input.answerText,
    abstained: input.abstained,
    citations: input.citations,
    evidence: input.evidence,
    subQuestions: [],
    hops: 0,
    toolsUsed: input.evidence.length > 0 ? ['all_sources_search'] : [],
    unknownToolCalls: [],
    latencyMs: input.latencyMs,
    costUsd: input.costUsd,
    usage: input.usage,
    models: input.models,
    guardrails: [],
    error: null,
  };

  const verdicts = await guardrails.checkRun({
    question: input.question.question,
    answer: { text: run.answerText, citations: run.citations, abstained: run.abstained },
    evidence: input.evidence.map((record) => ({
      evidenceId: record.evidenceId,
      docId: record.docId,
      source: record.source,
      title: record.title,
      text: record.text ?? '',
      distance: record.distance,
      retrievedBy: 'single-shot',
      tool: record.tool,
    })),
  });

  return { ...run, guardrails: toGuardrailScores(verdicts) };
}

function emptyRun(
  question: EvalQuestion,
  runId: string,
  latencyMs: number,
  error: unknown,
): EvalRun {
  return {
    questionId: question.id,
    mode: 'single-shot',
    question: question.question,
    runId,
    answerText: '',
    abstained: false,
    citations: [],
    evidence: [],
    subQuestions: [],
    hops: 0,
    toolsUsed: [],
    unknownToolCalls: [],
    latencyMs,
    costUsd: 0,
    usage: { inputTokens: 0, outputTokens: 0 },
    models: [],
    guardrails: [],
    error: error instanceof Error ? error.message : String(error),
  };
}
