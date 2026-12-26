import { describe, expect, it } from 'vitest';
import { emptyRun, type RunView, type ToolCall } from './run-state';
import { currentActivity, listWords, searchedSources } from './narrate';

function call(tool: string, hop = 0, finished = true): ToolCall {
  return {
    key: `${tool}-${hop}`,
    subQuestionId: 'sq1',
    tool,
    input: 'q',
    startedAtMs: 0,
    latencyMs: finished ? 10 : null,
    evidenceIds: [],
    hop,
    error: null,
  };
}

describe('listWords', () => {
  it('joins with commas and a final "and"', () => {
    expect(listWords(['email', 'chat', 'notes'])).toBe('email, chat and notes');
    expect(listWords(['chat'])).toBe('chat');
  });
});

describe('currentActivity', () => {
  it('names the sources being searched', () => {
    const view: RunView = {
      ...emptyRun,
      status: 'streaming',
      triage: { complexity: 'complex', reasoning: '', atMs: 0 },
      plannedAtMs: 0,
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
