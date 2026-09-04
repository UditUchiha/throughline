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
    sessionId: 'session-1',
    runId: 'run-1',
    complexity: 'simple',
    subQuestions: [],
    evidence: [evidence(1), evidence(2)],
    memoryUsed: [],
    hops: 1,
    answer: null,
    events: [],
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

    const split = () =>
      state({
        subQuestions: [sq('sq1', 'What caused the delay?'), sq('sq2', 'When did it ship?')],
        events: [1, 2].map((n) => ({
          type: 'tool_finished',
          tool: 'mail_search',
          latencyMs: 1,
          subQuestionId: `sq${n}`,
          evidenceIds: [`ev-${n}`],
        })),
      });

    it('answers each part from the passages, then streams and remembers the combined answer once', async () => {
      const cause = 'Billing failed [1].';
      const date = 'It shipped on Friday [2].';
      const { llm, prompts } = stubLlm(
        { findings: [{ passage: 1, excerpt: 'Passage 1', sentence: 'Billing failed.' }] },
        { findings: [{ passage: 2, excerpt: 'Passage 2', sentence: 'It shipped on Friday.' }] },
      );
      const { config, emitted } = graphConfig();
      const update = await new SynthesizeNode(llm).run(split(), config);
      expect(prompts).toHaveLength(2);
      expect(prompts[0]).toContain('Part to answer: What caused the delay?');
      expect(prompts[1]).toContain('Part to answer: When did it ship?');
      expect(prompts[1]).not.toContain(cause);
      expect(answerOf(update).text).toBe([cause, date].join('\n\n'));
      expect(answerOf(update).citations.map((c) => c.evidenceId)).toEqual(['ev-1', 'ev-2']);
      expect(update.turns).toEqual([expect.objectContaining({ answer: answerOf(update).text })]);
      expect(emitted.filter((e) => e.type === 'token_delta')).toHaveLength(1);
    });

    it.each([
      { findings: [{ passage: 2, excerpt: 'Passage 1', sentence: 'Wrong source.' }] },
      { findings: [{ passage: 99, excerpt: 'Passage 2', sentence: 'Invented source.' }] },
      { findings: [] },
      'malformed',
    ])('keeps supported parts and identifies the missing part', async (reply) => {
      const { llm } = stubLlm(
        { findings: [{ passage: 1, excerpt: 'Passage 1', sentence: 'Billing failed.' }] },
        reply,
      );
      const update = await new SynthesizeNode(llm).run(split(), graphConfig().config);
      const answer = answerOf(update);
      expect(answer.abstained).toBe(false);
      expect(answer.text).toContain('Billing failed [1].');
      expect(answer.text).toContain('When did it ship?');
      expect(answer.citations).toEqual([{ marker: 1, evidenceId: 'ev-1' }]);
    });

    it.each([
      ['Shipped on April 22 … certificate renewal', true],
      ['shipped on April 22 ... certificate renewal', true],
      ['certificate renewal ... Shipped on April 22', false],
      ['Shipped on April 22 ... network outage', false],
    ])(
      'checks separated quote fragments against the cited passage (%s)',
      async (excerpt, supported) => {
        const input = split();
        input.evidence[1] = {
          ...evidence(2),
          text: 'Shipped on April 22 after resolving a last-minute certificate renewal.',
        };
        const { llm } = stubLlm(
          { findings: [{ passage: 1, excerpt: 'Passage 1', sentence: 'Billing failed.' }] },
          { findings: [{ passage: 2, excerpt, sentence: 'It shipped on April 22.' }] },
        );

        const answer = answerOf(await new SynthesizeNode(llm).run(input, graphConfig().config));
        const expectedIds = supported ? ['ev-1', 'ev-2'] : ['ev-1'];
        expect(answer.citations.map((citation) => citation.evidenceId)).toEqual(expectedIds);
      },
    );

    it('abstains once when none of the parts are supported', async () => {
      const { llm } = stubLlm({ findings: [] });
      const update = await new SynthesizeNode(llm).run(split(), graphConfig().config);
      expect(answerOf(update)).toEqual({
        text: 'I could not find this in the available sources.',
        abstained: true,
        citations: [],
      });
    });

    it('excludes the breadth query and later search queries from the answer parts', async () => {
      const { llm, prompts } = stubLlm({ answer: 'Billing failed [1].', abstained: false });
      const input = split();
      input.subQuestions.push(sq('sq0', 'Breadth query'), sq('sq3', 'Later search', 1));
      await new SynthesizeNode(llm).run(input, graphConfig().config);
      expect(prompts).toHaveLength(2);
      expect(prompts.join(' ')).not.toMatch(/Breadth query|Later search/);
    });

    it('adds no checklist for a question planned as one part', async () => {
      const { llm, prompts } = stubLlm({ answer: 'It shipped late [1].', abstained: false });
      const { config } = graphConfig();

      await new SynthesizeNode(llm).run(
        state({ subQuestions: [sq('sq0', 'Did it ship?'), sq('sq1', 'Did Helios ship?')] }),
        config,
      );

      expect(prompts).toHaveLength(1);
      expect(prompts[0]).not.toContain('Part to answer:');
    });

    it('links shared search results to their final passage numbers and omits dropped hits', async () => {
      const { llm, prompts } = stubLlm({ answer: 'It shipped [1].', abstained: false });
      const finished = (subQuestionId: string, evidenceIds: string[]) =>
        ({
          type: 'tool_finished',
          tool: 'mail_search',
          latencyMs: 1,
          subQuestionId,
          evidenceIds,
        }) as const;
      await new SynthesizeNode(llm).run(
        state({
          subQuestions: [sq('sq1', 'Who?'), sq('sq2', 'When?'), sq('sq3', 'Where?')],
          evidence: Array.from({ length: 13 }, (_, i) => evidence(23 - i)),
          events: [
            finished('sq1', ['ev-23', 'ev-14', 'ev-11']),
            finished('sq2', ['ev-11', 'ev-11']),
            finished('sq3', []),
          ],
        }),
        graphConfig().config,
      );
      expect(prompts[0]).toContain('Search matches: [4] [1]');
      expect(prompts[1]).toContain('Search matches: [1]');
      expect(prompts[2]).not.toContain('Search matches:');
    });
  });
});
