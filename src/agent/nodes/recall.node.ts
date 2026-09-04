import { Inject, Injectable, Logger } from '@nestjs/common';
import type { LangGraphRunnableConfig } from '@langchain/langgraph';
import { z } from 'zod';
import { LLM_SERVICE } from '../../ai/llm/llm.constants';
import type { LlmService } from '../../ai/llm/llm.types';
import { LongTermMemoryService } from '../../memory/long-term-memory.service';
import type { MemoryFact } from '../../memory/memory.types';
import type { MemoryRef, SessionTurn } from '../agent.types';
import { createEmitter, getRunContext, recordUsage } from '../agent-run-context';
import { SESSION_TURN_KIND } from '../memory-context';
import type { AgentState, AgentStateUpdate } from '../state';
import { parseJsonObject } from '../structured-output';

/** How much of a recalled answer the resolver and the memory panel see. */
const ANSWER_PREVIEW_CHARS = 320;

const RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    standalone: {
      type: 'string',
      description: 'The question rewritten so it can be understood on its own.',
    },
    isFollowUp: {
      type: 'boolean',
      description: 'True only if the question depended on the earlier turns.',
    },
  },
  required: ['standalone', 'isFollowUp'],
  additionalProperties: false,
};

// A non-string rewrite is discarded and the run answers the question as asked.
const recallResponseSchema = z.object({
  standalone: z.string().optional(),
  isFollowUp: z.boolean().optional(),
});

const SYSTEM_PROMPT = `You rewrite follow-up questions so a search system can answer them without the conversation.

You are given the earlier turns of a conversation and the visitor's latest question. Replace
pronouns and elliptical references ("it", "that decision", "he", "the same project", "why?")
with the specific thing they refer to, taken from the earlier turns.

Rules:
- Change as little as possible. Substituting a referent is the whole job; do not add detail,
  do not merge in the previous question, and do not answer anything.
- If the latest question already stands on its own, return it unchanged and set
  isFollowUp to false. That is the common case and it is not a failure.
- Never invent a referent the earlier turns do not contain. If nothing there resolves the
  reference, return the question unchanged with isFollowUp false.
Reply with JSON only.`;

/**
 * The one place a run reads memory. First resolves a follow-up against the
 * session's earlier turns, then searches long-term facts with the *resolved*
 * question (a raw pronoun embeds to nothing useful). Runs before `triage`, which
 * can route a simple question past `plan`.
 */
@Injectable()
export class RecallNode {
  private readonly logger = new Logger(RecallNode.name);

  constructor(
    @Inject(LLM_SERVICE) private readonly llm: LlmService,
    private readonly memory: LongTermMemoryService,
  ) {}

  async run(state: AgentState, config: LangGraphRunnableConfig): Promise<AgentStateUpdate> {
    const { emit, events } = createEmitter(config);
    const { signal } = getRunContext(config);

    const turnRefs = state.turns.map(toTurnRef);
    const resolved = await this.resolveAgainstSession(state, config, signal);
    const question = resolved ?? state.question;

    const facts = await this.recallFacts(question, signal);
    const refs = [...turnRefs, ...facts.map(toFactRef)];

    // No empty `memory_read`: the event means "memory contributed", not "was consulted".
    if (refs.length === 0 && resolved === null) return {};

    if (refs.length > 0) emit({ type: 'memory_read', refs });
    if (resolved !== null) emit({ type: 'followup_resolved', original: state.question, resolved });

    return {
      // `askedQuestion` keeps what was typed, for the turn record and the UI.
      ...(resolved === null ? {} : { question: resolved }),
      memoryUsed: refs,
      events,
    };
  }

  /** Never a reason for the run to fail. */
  private async recallFacts(question: string, signal?: AbortSignal): Promise<MemoryFact[]> {
    try {
      return await this.memory.recall(question, signal);
    } catch (error) {
      this.logger.warn(
        `Long-term memory recall failed, continuing without it: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return [];
    }
  }

  /** The resolved question, or `null` to keep it as asked. No model call on a first turn. */
  private async resolveAgainstSession(
    state: AgentState,
    config: LangGraphRunnableConfig,
    signal: AbortSignal,
  ): Promise<string | null> {
    if (state.turns.length === 0) return null;

    const user = [
      'Earlier turns in this conversation:',
      state.turns.map(describeTurn).join('\n\n'),
      '',
      `Latest question: ${state.question}`,
    ].join('\n');

    const result = await this.llm.chat([{ role: 'user', content: user }], {
      system: SYSTEM_PROMPT,
      tier: 'fast',
      jsonSchema: RESPONSE_SCHEMA,
      signal,
    });

    recordUsage(config, result);

    const parsed = parseJsonObject(result.text, recallResponseSchema);
    if (!parsed) {
      this.logger.warn(`Unparseable recall response, using the question as asked: ${result.text}`);
      return null;
    }

    const standalone = parsed.standalone?.trim();
    if (!parsed.isFollowUp || !standalone || standalone === state.question) return null;

    // Resolving a referent only lengthens a question; a shorter one is a summary.
    if (standalone.length < state.question.length) {
      this.logger.warn(
        `Discarding a recall rewrite shorter than the question asked: "${standalone}"`,
      );
      return null;
    }

    return standalone;
  }
}

function describeTurn(turn: SessionTurn): string {
  const asked = turn.standalone ?? turn.question;
  return `Q: ${asked}\nA: ${preview(turn.answer)}`;
}

function toTurnRef(turn: SessionTurn, index: number): MemoryRef {
  return {
    // Positional, so the UI can key list items by it.
    id: `turn-${index + 1}`,
    kind: SESSION_TURN_KIND,
    text: `${turn.standalone ?? turn.question} — ${preview(turn.answer)}`,
  };
}

function toFactRef(fact: MemoryFact): MemoryRef {
  return { id: `fact-${fact.id}`, kind: fact.kind, text: fact.text };
}

function preview(text: string): string {
  return text.length <= ANSWER_PREVIEW_CHARS ? text : `${text.slice(0, ANSWER_PREVIEW_CHARS)}…`;
}
