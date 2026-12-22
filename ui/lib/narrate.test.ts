import { describe, expect, it } from 'vitest';
import { emptyRun, type RunView, type ToolCall } from './run-state';
import { currentActivity, listWords, processSummary, searchedSources } from './narrate';

function call(tool: string, hop = 0, finished = true): ToolCall {
  return {
    key: `${tool}-${hop}`,
    subQuestionId: 'sq1',
    tool,
    input: 'q',
    startedAtMs: 0,
    finishedAtMs: finished ? 10 : null,
    latencyMs: finished ? 10 : null,
    evidenceIds: [],
    hop,
    error: null,
  };
}

const evidence = (id: string) => ({
  evidenceId: id,
  docId: id,
  source: 'notes' as const,
  title: id,
  text: 'x',
  distance: 0.5,
  retrievedBy: 'sq1',
  tool: 'notes_search',
});

describe('listWords', () => {
  it('joins with commas and a final "and"', () => {
    expect(listWords(['email', 'chat', 'notes'])).toBe('email, chat and notes');
    expect(listWords(['chat'])).toBe('chat');
  });
});

describe('processSummary', () => {
  it('describes a decomposed run with a follow-up search', () => {
    const view: RunView = {
      ...emptyRun,
      status: 'finished',
      toolCalls: [call('notes_search'), call('chat_search'), call('mail_search', 1)],
      evidence: [evidence('a'), evidence('b'), evidence('c')],
      citations: [
        { marker: 1, evidenceId: 'a' },
        { marker: 2, evidenceId: 'b' },
      ],
      latencyMs: 17_300,
    };
    expect(processSummary(view)).toBe(
      'Searched notes, chat and email in 2 parts, went back for one more search, then read 3 passages and cited 2. It took 17 seconds.',
    );
  });
});

describe('currentActivity', () => {
  it('names the sources being searched', () => {
    const view: RunView = {
      ...emptyRun,
      status: 'streaming',
      triage: { complexity: 'complex', reasoning: '' },
      planned: true,
      toolCalls: [call('chat_search', 0, false), call('notes_search', 0, false)],
    };
    expect(currentActivity(view)).toBe('Searching chat and notes');
  });
});

describe('searchedSources with a connector', () => {
  it('names the connector instead of calling it every source', () => {
    expect(searchedSources([call('obsidian_search_notes')])).toEqual(['Obsidian']);
    expect(searchedSources([call('all_sources_search'), call('obsidian_search_notes')])).toEqual([
      'every source',
      'Obsidian',
    ]);
  });
});

describe('searchedSources', () => {
  it('says every source once instead of listing single sources beside it', () => {
    expect(
      searchedSources([call('all_sources_search'), call('notes_search'), call('mail_search')]),
    ).toEqual(['every source']);
    expect(searchedSources([call('notes_search'), call('mail_search')])).toEqual([
      'notes',
      'email',
    ]);
  });
});
