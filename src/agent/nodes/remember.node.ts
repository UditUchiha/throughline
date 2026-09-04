import { Injectable } from '@nestjs/common';
import type { LangGraphRunnableConfig } from '@langchain/langgraph';
import { LongTermMemoryService } from '../../memory/long-term-memory.service';
import type { MemoryFact } from '../../memory/memory.types';
import type { MemoryRef } from '../agent.types';
import { createEmitter, getRunContext } from '../agent-run-context';
import type { AgentState, AgentStateUpdate } from '../state';

/**
 * Runs long-term memory extraction over the finished exchange. It sits after
 * `synthesize` so the answer has already streamed; only `run_finished` waits.
 * The session turn is written by `synthesize` so it survives this node failing.
 */
@Injectable()
export class RememberNode {
  constructor(private readonly memory: LongTermMemoryService) {}

  async run(state: AgentState, config: LangGraphRunnableConfig): Promise<AgentStateUpdate> {
    const { emit, events } = createEmitter(config);
    const { runId, sessionId, signal } = getRunContext(config);

    // An abstention says something about the corpus, not the person asking.
    if (!state.answer || state.answer.abstained) return {};
    if (signal.aborted) return {};

    const { stored, merged } = await this.memory.remember(
      {
        // The literal utterance: the resolved rewrite is our words, not theirs.
        question: state.askedQuestion || state.question,
        answer: state.answer.text,
      },
      { runId, sessionId },
      signal,
    );

    const refs = [...stored.map(toRef('stored')), ...merged.map(toRef('restated'))];
    if (refs.length === 0) return {};

    emit({ type: 'memory_written', refs });
    return { events };
  }
}

// A merged fact is reported as a restatement: no new row, but memory did change.
function toRef(outcome: 'stored' | 'restated'): (fact: MemoryFact) => MemoryRef {
  return (fact) => ({
    id: `fact-${fact.id}`,
    kind: outcome === 'stored' ? fact.kind : `${fact.kind} · restated ×${fact.accessCount}`,
    text: fact.text,
  });
}
