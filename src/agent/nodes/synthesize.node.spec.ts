import type { LangGraphRunnableConfig } from '@langchain/langgraph';
import type { ChatResult, LlmService } from '../../ai/llm/llm.types';
import { AGENT_RUN_CONTEXT, type AgentRunContext } from '../agent-run-context';
import type { AgentAnswer, Evidence, MemoryRef } from '../agent.types';
import type { EmittedAgentEvent } from '../events';
import type { AgentState, AgentStateUpdate } from '../state';
import { SynthesizeNode } from './synthesize.node';

function stubLlm(
  first: object | string,
  ...following: (object | string)[]
): { llm: LlmService; prompts: string[] } {
  const responses = [first, ...following];
  const prompts: string[] = [];
  const llm: LlmService = {
    chat: (messages) => {
      const payload = responses[prompts.length] ?? first;
      prompts.push(messages.map((message) => message.content).join('\n'));
      if (payload instanceof Error) return Promise.reject(payload);
      const result: ChatResult = {
        text: typeof payload === 'string' ? payload : JSON.stringify(payload),
        provider: 'gemini',
        model: 'stub',
        usage: { inputTokens: 1, outputTokens: 1 },
        latencyMs: 0,
        costUsd: null,
      };
      return Promise.resolve(result);
    },
  };
  return { llm, prompts };
}

function graphConfig(): { config: LangGraphRunnableConfig; emitted: EmittedAgentEvent[] } {
  const emitted: EmittedAgentEvent[] = [];
  const context: AgentRunContext = {
    runId: 'run-1',
    sessionId: 'session-1',
    sink: (event) => emitted.push(event),
    signal: new AbortController().signal,
    counter: { seq: 0 },
    usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
    models: [],
    spans: [],
    rootSpanId: 'span-root',
    activeNodeSpanId: null,
  };
  return { config: { configurable: { [AGENT_RUN_CONTEXT]: context } }, emitted };
}

function evidence(chunkId: number): Evidence {
  return {
    evidenceId: `ev-${chunkId}`,
    docId: `doc-${chunkId}`,
    source: 'mail',
    title: `Article ${chunkId}`,
    text: `Passage ${chunkId}`,
    distance: 0.1 * chunkId,
    retrievedBy: 'sq1',
    tool: 'mail_search',
  };
}

const REMEMBERED: MemoryRef = {
  id: 'fact-4',
  kind: 'relationship',
  text: 'The user works on the Helios billing migration.',
};

const SESSION_TURN: MemoryRef = {
  id: 'turn-1',
  kind: 'session_turn',
  text: 'Why did it slip? — because load testing failed.',
};

function state(overrides: Partial<AgentState> = {}): AgentState {
  return {
    question: 'Did it ship on time?',
    askedQuestion: 'Did it ship on time?',
    complexity: 'simple',
    subQuestions: [],
    evidence: [evidence(1), evidence(2)],
    memoryUsed: [],
    hops: 1,
    answer: null,
    turns: [],
    ...overrides,
  };
}

// `AgentStateUpdate['answer']` is a union with LangGraph's `OverwriteValue`; narrow, don't cast.
function answerOf(update: AgentStateUpdate): AgentAnswer {
  const { answer } = update;
  if (!answer || typeof answer !== 'object' || !('text' in answer)) {
    throw new Error(`Expected the node to return an answer, got ${JSON.stringify(answer)}`);
  }
  return answer;
}

describe('SynthesizeNode', () => {
  it('resolves the markers it was shown', async () => {
    const { llm } = stubLlm({ answer: 'It shipped late [1][2].', abstained: false });
    const { config } = graphConfig();

    const update = await new SynthesizeNode(llm).run(state(), config);

    expect(answerOf(update).citations).toEqual([
      { marker: 1, evidenceId: 'ev-1' },
      { marker: 2, evidenceId: 'ev-2' },
    ]);
  });

  it('emits a full abstention without the citations the model attached', async () => {
    const { llm } = stubLlm({
      answer: 'I could not find this in the available sources. [1][2]',
      abstained: true,
    });
    const { config, emitted } = graphConfig();
    const update = await new SynthesizeNode(llm).run(state(), config);

    expect(answerOf(update)).toEqual({
      text: 'I could not find this in the available sources.',
      citations: [],
      abstained: true,
    });
    expect(emitted).toContainEqual(
      expect.objectContaining({
        type: 'token_delta',
        text: 'I could not find this in the available sources.',
      }),
    );
  });

  it('keeps citations for the part the sources answer', async () => {
    const text = 'It shipped late [1]. The available sources do not identify who signed off.';
    const { llm } = stubLlm({ answer: text, abstained: false });
    const { config } = graphConfig();
    const update = await new SynthesizeNode(llm).run(state(), config);

    expect(answerOf(update)).toEqual({
      text,
      citations: [{ marker: 1, evidenceId: 'ev-1' }],
      abstained: false,
    });
  });

  describe('remembered facts are context, never evidence', () => {
    // Remembered facts reach synthesis in an unnumbered block, so they can never be cited.
    it('puts a fact in the prompt but outside the numbered passages', async () => {
      const { llm, prompts } = stubLlm({ answer: 'It shipped late [1].', abstained: false });
      const { config } = graphConfig();

      await new SynthesizeNode(llm).run(state({ memoryUsed: [REMEMBERED] }), config);

      const [prompt] = prompts;
      expect(prompt).toContain('The user works on the Helios billing migration.');

      // After the passage block, not inside it: everything in there is citable.
      const passages = prompt.indexOf('Passages:');
      const fact = prompt.indexOf('The user works on the Helios billing migration.');
      expect(passages).toBeGreaterThanOrEqual(0);
      expect(fact).toBeGreaterThan(passages);
      expect(prompt).toContain('never cite them');
    });

    it('strips a citation the model invented for a remembered fact', async () => {
      // Two passages were shown, so [3] can only be the model citing the memory block.
      const { llm } = stubLlm({
        answer: 'It shipped late [1]. The user works on Helios [3].',
        abstained: false,
      });
      const { config } = graphConfig();

      const update = await new SynthesizeNode(llm).run(state({ memoryUsed: [REMEMBERED] }), config);

      const answer = answerOf(update);
      expect(answer.citations).toEqual([{ marker: 1, evidenceId: 'ev-1' }]);
      expect(answer.text).not.toContain('[3]');
      // Every surviving citation still resolves to a real retrieved chunk.
      const evidenceIds = state().evidence.map((piece) => piece.evidenceId);
      for (const citation of answer.citations) {
        expect(evidenceIds).toContain(citation.evidenceId);
      }
    });

    it('does not put the session transcript in front of the answer model', async () => {
      const { llm, prompts } = stubLlm({ answer: 'It shipped late [1].', abstained: false });
      const { config } = graphConfig();

      await new SynthesizeNode(llm).run(state({ memoryUsed: [SESSION_TURN, REMEMBERED] }), config);

      // A previous answer here could be reused as if grounded in this run's evidence.
      expect(prompts[0]).not.toContain('because load testing failed');
      expect(prompts[0]).toContain('The user works on the Helios billing migration.');
    });

    it('adds no memory heading when nothing was recalled', async () => {
      const { llm, prompts } = stubLlm({ answer: 'It shipped late [1].', abstained: false });
      const { config } = graphConfig();

      await new SynthesizeNode(llm).run(state(), config);

      expect(prompts[0]).not.toContain('Remembered about the person asking');
    });
  });

  it('fails instead of claiming the sources hold no answer when no search worked', async () => {
    const sq = (id: string, status: 'done' | 'failed') =>
      ({ id, text: 'q', tool: 'mail_search', status, hop: 0 }) as const;
    const run = (...subQuestions: ReturnType<typeof sq>[]) =>
      new SynthesizeNode(stubLlm('unused').llm).run(
        state({ evidence: [], subQuestions }),
        graphConfig().config,
      );

    await expect(run(sq('sq0', 'failed'), sq('sq1', 'failed'))).rejects.toThrow(
      'Every search failed',
    );
    // One search ran and found nothing, so an abstention is honest.
    expect(answerOf(await run(sq('sq0', 'done'), sq('sq1', 'failed'))).abstained).toBe(true);
  });

  it('asks again after an unusable reply, and fails when the second is no better', async () => {
    const good = { answer: 'It shipped late [1].', abstained: false };
    const recovered = await new SynthesizeNode(stubLlm('not json', good).llm).run(
      state(),
      graphConfig().config,
    );
    expect(answerOf(recovered).text).toBe('It shipped late [1].');

    for (const second of ['still not json', new Error('quota')]) {
      const { llm } = stubLlm('not json', second);
      await expect(new SynthesizeNode(llm).run(state(), graphConfig().config)).rejects.toThrow();
    }
  });

  it('reads a grouped marker as separate citations', async () => {
    const { llm } = stubLlm({ answer: 'It shipped late [1, 2].', abstained: false });
    const answer = answerOf(await new SynthesizeNode(llm).run(state(), graphConfig().config));

    expect(answer.text).toBe('It shipped late [1][2].');
    expect(answer.citations.map((citation) => citation.marker)).toEqual([1, 2]);
  });

  it('records the turn even with no evidence to answer from', async () => {
    const { llm } = stubLlm({ answer: 'unused', abstained: false });
    const { config, emitted } = graphConfig();

    const update = await new SynthesizeNode(llm).run(state({ evidence: [] }), config);

    expect(answerOf(update).abstained).toBe(true);
    // The turn is committed here, so it survives every exit, including ones with no model call.
    expect(update.turns).toHaveLength(1);
    expect(emitted.some((event) => event.type === 'memory_written')).toBe(true);
  });

  it('keeps what the visitor asked on the turn, alongside the resolved form', async () => {
    const { llm } = stubLlm({ answer: 'It shipped late [1].', abstained: false });
    const { config } = graphConfig();

    const update = await new SynthesizeNode(llm).run(
      state({ question: 'Did Helios ship on time?', askedQuestion: 'Did it ship on time?' }),
      config,
    );

    expect(update.turns?.[0]).toMatchObject({
      question: 'Did it ship on time?',
      standalone: 'Did Helios ship on time?',
    });
  });

  describe('planned parts', () => {
    const sq = (id: string, text: string, hop = 0) =>
      ({ id, text, tool: 'mail_search', status: 'done', hop }) as const;

    it('writes one answer with the plan as a checklist, leaving out search-only queries', async () => {
      const { llm, prompts } = stubLlm({ answer: 'Billing failed [1].', abstained: false });
      const { config, emitted } = graphConfig();
      const update = await new SynthesizeNode(llm).run(
        state({
          subQuestions: [
            sq('sq0', 'Breadth query'),
            sq('sq1', 'What caused the delay?'),
            sq('sq2', 'When did it ship?'),
            sq('sq3', 'Later search', 1),
          ],
        }),
        config,
      );
      expect(prompts).toHaveLength(1);
      expect(prompts[0]).toContain('- What caused the delay?\n- When did it ship?');
      expect(prompts[0]).not.toMatch(/Breadth query|Later search/);
      expect(update.turns).toEqual([expect.objectContaining({ answer: 'Billing failed [1].' })]);
      expect(emitted.filter((e) => e.type === 'token_delta')).toHaveLength(1);
    });

    it('adds no checklist for a question planned as one part', async () => {
      const { llm, prompts } = stubLlm({ answer: 'It shipped late [1].', abstained: false });
      await new SynthesizeNode(llm).run(
        state({ subQuestions: [sq('sq0', 'Did it ship?'), sq('sq1', 'Did Helios ship?')] }),
        graphConfig().config,
      );
      expect(prompts[0]).not.toContain('checklist');
    });
  });

  describe('an answer that cites nothing', () => {
    const uncited = { answer: 'It shipped late.', abstained: false };

    it('is asked for once more', async () => {
      const { llm, prompts } = stubLlm(uncited, {
        answer: 'It shipped late [2].',
        abstained: false,
      });
      const update = await new SynthesizeNode(llm).run(state(), graphConfig().config);
      expect(prompts).toHaveLength(2);
      expect(answerOf(update).citations).toEqual([{ marker: 2, evidenceId: 'ev-2' }]);
    });

    it.each([uncited, { answer: 'Late [9].', abstained: false }, 'malformed', new Error('quota')])(
      'is kept when the second try is no better',
      async (reply) => {
        const { llm, prompts } = stubLlm(uncited, reply);
        const update = await new SynthesizeNode(llm).run(state(), graphConfig().config);
        expect(prompts).toHaveLength(2);
        expect(answerOf(update)).toEqual({
          text: 'It shipped late.',
          citations: [],
          abstained: false,
        });
      },
    );
  });

  it('keeps all the asked question found, then the best of each other search', async () => {
    const found = (chunkId: number, retrievedBy: string) => ({ ...evidence(chunkId), retrievedBy });
    const { llm, prompts } = stubLlm({ answer: 'It shipped late [1].', abstained: false });
    await new SynthesizeNode(llm).run(
      state({
        subQuestions: [
          { id: 'sq0', text: 'Did it ship on time?', tool: 't', status: 'done', hop: 0 },
          { id: 'sq1', text: 'When?', tool: 't', status: 'done', hop: 0 },
        ],
        // The other searches look closer by distance, which is not comparable across queries.
        evidence: [
          ...Array.from({ length: 12 }, (_, i) => found(100 + i, 'sq0')),
          ...Array.from({ length: 9 }, (_, i) => found(1 + i, 'sq1')),
          found(50, 'sq2'),
        ],
      }),
      graphConfig().config,
    );
    const shown = [...prompts[0].matchAll(/Passage (\d+)/g)].map((match) => Number(match[1]));
    expect(shown.slice(0, 12)).toEqual(Array.from({ length: 12 }, (_, i) => 100 + i));
    expect(shown).toHaveLength(20);
    expect(shown).toContain(50);
    expect(shown).not.toContain(9);
  });
});
