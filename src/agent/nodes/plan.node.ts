import { Inject, Injectable, Logger } from '@nestjs/common';
import type { LangGraphRunnableConfig } from '@langchain/langgraph';
import { z } from 'zod';
import { LLM_SERVICE } from '../../ai/llm/llm.constants';
import type { LlmService } from '../../ai/llm/llm.types';
import { AppConfigService } from '../../config/app-config.service';
import type { SubQuestion } from '../agent.types';
import { createEmitter, getRunContext, recordUsage } from '../agent-run-context';
import { renderMemoryBlock } from '../memory-context';
import type { AgentState, AgentStateUpdate } from '../state';
import { parseJsonObject } from '../structured-output';
import { ToolRegistry } from '../tools/tool-registry';

/** Reserved id of the verbatim-question search, so a planner id cannot collide with it. */
export const BREADTH_QUERY_ID = 'sq0';

const RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    subQuestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Short identifier, e.g. "sq1".' },
          text: {
            type: 'string',
            description: 'A standalone question about one topic, naming the details to look up.',
          },
          tool: { type: 'string', description: 'Name of the tool that should answer it.' },
          dependsOn: {
            type: 'array',
            items: { type: 'string' },
            description: 'Ids that must be answered first. Empty unless genuinely sequential.',
          },
        },
        required: ['id', 'text', 'tool', 'dependsOn'],
        additionalProperties: false,
      },
    },
  },
  required: ['subQuestions'],
  additionalProperties: false,
};

// Fields are optional because `normalise` defaults each one; the schema only rejects
// wrong types. A malformed list degrades to no plan, i.e. a single broad search.
const planResponseSchema = z.object({
  subQuestions: z
    .array(
      z.object({
        id: z.string().optional(),
        text: z.string().optional(),
        tool: z.string().optional(),
        dependsOn: z.array(z.string()).optional(),
      }),
    )
    .catch([]),
});

type PlanResponse = z.infer<typeof planResponseSchema>;

/** Decomposes a complex question into independently searchable sub-questions. */
@Injectable()
export class PlanNode {
  private readonly logger = new Logger(PlanNode.name);

  constructor(
    @Inject(LLM_SERVICE) private readonly llm: LlmService,
    private readonly tools: ToolRegistry,
    private readonly config: AppConfigService,
  ) {}

  async run(state: AgentState, config: LangGraphRunnableConfig): Promise<AgentStateUpdate> {
    const { emit, events } = createEmitter(config);
    const { signal } = getRunContext(config);
    const maxFanOut = this.config.maxFanOut;

    const system = `You plan retrieval for a system searching a company's email, chat and meeting notes.

Write up to ${maxFanOut} independent search questions, one for each thing the user asks. The answer
writer will also use them as a checklist, so each must say which details it needs, with no
dependence on the other questions.

Search targets you may name in your JSON output. These are labels to choose between, not
functions to call — never emit a tool call, only JSON:
${this.tools.describeForPlanner()}

Rules:
- Word each one as a plain question about the subject. Never mention email, chat, notes or
  searching in the text; the target already says where to look.
- Split by what is asked, never by where it might be recorded. Do not ask the same thing twice.
- Assign each sub-question the single target most likely to hold that evidence.
- When the user asks for a current or latest value, or whether something changed, ask for the
  latest value and any later change to it, and use the target that covers every source. Changes are
  often announced somewhere other than the original.
- Leave "dependsOn" empty unless a sub-question genuinely cannot be phrased without the answer
  to another. Independent sub-questions run in parallel, so needless dependencies cost latency.
- Do not invent target names. Use only the names listed above.
Reply with JSON only.`;

    const result = await this.llm.chat([{ role: 'user', content: this.renderUser(state) }], {
      system,
      tier: 'fast',
      jsonSchema: RESPONSE_SCHEMA,
      signal,
    });

    recordUsage(config, result);

    const parsed = parseJsonObject(result.text, planResponseSchema);
    const subQuestions = this.normalise(parsed?.subQuestions ?? [], state.question, maxFanOut);

    emit({ type: 'plan_created', subQuestions });
    return { subQuestions, events };
  }

  // Memory is framed as fallible background: it may disambiguate the question but
  // must never become a sub-question of its own.
  private renderUser(state: AgentState): string {
    const memory = renderMemoryBlock(state.memoryUsed);
    if (!memory) return state.question;

    return [
      `Question: ${state.question}`,
      '',
      'Background remembered about the person asking, from earlier conversations. Use it only',
      'to disambiguate what they are asking about. It may be out of date, it is not part of the',
      'question, and it is never something to go and search for on its own:',
      memory,
    ].join('\n');
  }

  // Repairs an over-long plan, unknown tools and dangling dependencies rather than
  // failing the run: a worse plan still answers, a thrown error does not.
  private normalise(
    proposed: PlanResponse['subQuestions'],
    question: string,
    maxFanOut: number,
  ): SubQuestion[] {
    const fallbackTool = this.tools.defaultToolName();

    if (proposed.length === 0) {
      this.logger.warn('Planner returned no sub-questions; falling back to a single broad search');
      return [{ id: 'sq1', text: question, tool: fallbackTool, status: 'pending', hop: 0 }];
    }

    // One slot is reserved for `breadthQuery`, so the total still respects MAX_FAN_OUT.
    const capped = proposed.slice(0, Math.max(maxFanOut - 1, 0));

    // Ids are assigned first so `dependsOn` can be checked against the final set.
    // Duplicate ids would collapse in the merge-by-id reducer and drop work.
    const ids = new Set<string>([BREADTH_QUERY_ID]);
    const assignedIds = capped.map((sq, i) => {
      let id = sq.id?.trim() || `sq${i + 1}`;
      if (ids.has(id)) {
        let n = capped.length;
        do {
          n += 1;
          id = `sq${n}`;
        } while (ids.has(id));
        this.logger.warn(`Planner reused sub-question id "${sq.id}"; renamed to "${id}"`);
      }
      ids.add(id);
      return id;
    });

    const decomposed = capped.map((sq, i) => {
      const id = assignedIds[i];
      const tool = sq.tool && this.tools.has(sq.tool) ? sq.tool : fallbackTool;
      if (tool !== sq.tool) {
        this.logger.warn(`Planner named unknown tool "${sq.tool}"; using ${fallbackTool}`);
      }

      // Self-references and dangling ids would deadlock the dependency drain.
      const dependsOn = (sq.dependsOn ?? []).filter((dep) => dep !== id && ids.has(dep));

      return {
        id,
        text: sq.text || question,
        tool,
        status: 'pending' as const,
        hop: 0,
        ...(dependsOn.length > 0 ? { dependsOn } : {}),
      };
    });

    return [this.breadthQuery(question, fallbackTool), ...decomposed];
  }

  /**
   * The question as asked, searched beside the decomposition. A rephrased
   * sub-question drifts from the wording of the document holding the other half
   * of a two-part answer; the original question tends to retrieve both.
   */
  private breadthQuery(question: string, tool: string): SubQuestion {
    return { id: BREADTH_QUERY_ID, text: question, tool, status: 'pending', hop: 0 };
  }
}
