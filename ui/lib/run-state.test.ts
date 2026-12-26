import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EmittedAgentEvent } from './agent-events';
import { currentActivity } from './narrate';
import { applyEvent, emptyRun, startRun, type RunView } from './run-state';
import { citedEvidence } from './passage';

/** Replays the API's `fixtures/runs/` in place (not copied) so contract drift fails here. */
const FIXTURE_DIR = join(__dirname, '..', '..', 'fixtures', 'runs');

function loadFixture(slug: string): { question: string; events: EmittedAgentEvent[] } {
  return JSON.parse(readFileSync(join(FIXTURE_DIR, `${slug}.json`), 'utf8')) as {
    question: string;
    events: EmittedAgentEvent[];
  };
}

function replay(slug: string): RunView {
  const fixture = loadFixture(slug);
  return fixture.events.reduce(applyEvent, startRun(fixture.question));
}

describe('applyEvent over recorded runs', () => {
  it('reduces every captured fixture to a finished run', () => {
    const slugs = readdirSync(FIXTURE_DIR)
      .filter((file) => file.endsWith('.json'))
      .map((file) => file.replace(/\.json$/, ''));

    expect(slugs.length).toBeGreaterThan(0);

    for (const slug of slugs) {
      const view = replay(slug);
      expect(view.status, slug).toBe('finished');
      expect(view.answer, slug).not.toBeNull();
      expect(view.evidence.length, slug).toBeGreaterThan(0);
      // An unclosed call would read "searching…" forever.
      expect(
        view.toolCalls.every((call) => call.latencyMs !== null),
        slug,
      ).toBe(true);
    }
  });

  it('links the project update to the original incident and the separate launch-day delay', () => {
    const view = replay('helios-project-update');
    const citedDocs = view.citations.map(
      ({ evidenceId }) => view.evidence.find((hit) => hit.evidenceId === evidenceId)?.docId,
    );
    expect(citedDocs).not.toContain(undefined);
    expect(citedDocs).toEqual(
      expect.arrayContaining([
        'notes.helios-loadtest-postmortem',
        'mail.thread-helios-launch-day.msg-1',
      ]),
    );
  });

  it('shows the second hop as a distinct round with its own reflection', () => {
    const view = replay('second-hop-board-outcomes');

    expect(view.plannedAtMs).not.toBeNull();
    expect(view.triage?.complexity).toBe('complex');
    expect(view.toolCalls.some((call) => call.hop > 0)).toBe(true);
    expect(view.reflections.some((reflection) => reflection.gapFound)).toBe(true);
    expect(view.subQuestions.some((subQuestion) => subQuestion.hop > 0)).toBe(true);
  });

  it('records a simple run as unplanned but still fully tracked', () => {
    const view = replay('simple-tariq-start');

    // No `plan_created` arrives; `tool_started` synthesises the sub-question.
    expect(view.plannedAtMs).toBeNull();
    expect(view.triage?.complexity).toBe('simple');
    expect(view.subQuestions).toHaveLength(1);
    expect(view.subQuestions[0].status).toBe('done');
    expect(view.toolCalls).toHaveLength(1);
  });

  it('treats an abstention as a finished run with no citations', () => {
    const view = replay('abstention-unanswerable');

    expect(view.status).toBe('finished');
    expect(view.answer?.abstained).toBe(true);
    expect(view.citations).toHaveLength(0);
    expect(view.error).toBeNull();
  });

  it('dedupes evidence retrieved by more than one sub-question', () => {
    const view = replay('abstention-unanswerable');
    const ids = view.evidence.map((evidence) => evidence.evidenceId);

    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('citedEvidence', () => {
  /** Synthesis sorts and truncates evidence before numbering: `[5]` is not the fifth chunk. */
  it('maps markers by the citation table, never by arrival order', () => {
    const view = replay('helios-project-update');
    // Reversed, because in a recording the markers can happen to match arrival order.
    const evidence = [...view.evidence].reverse();
    const cited = citedEvidence(evidence, view.citations);

    expect(view.citations.length).toBeGreaterThan(0);

    for (const citation of view.citations) {
      const entry = cited.find((item) => item.marker === citation.marker);
      expect(entry?.evidence.evidenceId).toBe(citation.evidenceId);

      const arrivalIndex = evidence.findIndex((item) => item.evidenceId === citation.evidenceId);
      expect(arrivalIndex).toBeGreaterThanOrEqual(0);
    }

    const anyDisagreement = view.citations.some(
      (citation) =>
        evidence.findIndex((item) => item.evidenceId === citation.evidenceId) !==
        citation.marker - 1,
    );
    expect(anyDisagreement).toBe(true);
  });

  it('labels sources 1, 2, 3 in the order the answer first cites them', () => {
    const evidence = ['a', 'b', 'c'].map((id) => ({
      ...replay('second-hop-board-outcomes').evidence[0],
      evidenceId: id,
    }));
    const citations = [
      { marker: 1, evidenceId: 'a' },
      { marker: 3, evidenceId: 'b' },
      { marker: 5, evidenceId: 'c' },
    ];
    const cited = citedEvidence(evidence, citations, 'First [1]. Then [5]. Last [3].');
    expect(cited.map((entry) => [entry.marker, entry.label])).toEqual([
      [1, 1],
      [5, 2],
      [3, 3],
    ]);
  });
});

describe('applyEvent edge cases', () => {
  const at = (ms: number) => new Date(Date.parse('2026-09-04T00:00:00.000Z') + ms).toISOString();

  it('reports a failed run without losing what already arrived', () => {
    const events = [
      { type: 'run_started', runId: 'r1', question: 'q', seq: 0, ts: at(0) },
      { type: 'triage_done', complexity: 'complex', reasoning: 'two sources', seq: 1, ts: at(10) },
      { type: 'run_failed', error: 'quota exhausted', seq: 2, ts: at(20) },
    ] as EmittedAgentEvent[];

    const view = events.reduce(applyEvent, startRun('q'));

    expect(view.status).toBe('failed');
    expect(view.error).toBe('quota exhausted');
    expect(view.triage?.complexity).toBe('complex');
  });

  it('falls back to the finished answer when no token_delta ever arrives', () => {
    const events = [
      { type: 'run_started', runId: 'r1', question: 'q', seq: 0, ts: at(0) },
      {
        type: 'run_finished',
        answer: {
          text: 'Because [1].',
          citations: [{ marker: 1, evidenceId: 'ev-1' }],
          abstained: false,
        },
        citations: [{ marker: 1, evidenceId: 'ev-1' }],
        usage: { inputTokens: 10, outputTokens: 5 },
        costUsd: null,
        latencyMs: 40,
        seq: 1,
        ts: at(40),
      },
    ] as EmittedAgentEvent[];

    const view = events.reduce(applyEvent, startRun('q'));

    expect(view.streamedText).toBe('Because [1].');
    expect(view.models).toEqual([]);
  });

  /** Only `error` separates a tool that threw from one that matched nothing. */
  it('marks a sub-question failed when its tool_finished carries an error', () => {
    const events = [
      { type: 'run_started', runId: 'r1', question: 'q', seq: 0, ts: at(0) },
      {
        type: 'plan_created',
        subQuestions: [
          { id: 'sq1', text: 'a', tool: 'mail_search', status: 'pending', hop: 0 },
          { id: 'sq2', text: 'b', tool: 'chat_search', status: 'pending', hop: 0 },
        ],
        seq: 1,
        ts: at(10),
      },
      {
        type: 'tool_started',
        subQuestionId: 'sq1',
        tool: 'mail_search',
        input: 'a',
        seq: 2,
        ts: at(20),
      },
      {
        type: 'tool_started',
        subQuestionId: 'sq2',
        tool: 'chat_search',
        input: 'b',
        seq: 3,
        ts: at(20),
      },
      {
        type: 'tool_finished',
        subQuestionId: 'sq1',
        tool: 'mail_search',
        evidenceIds: [],
        latencyMs: 12,
        error: 'index unavailable',
        seq: 4,
        ts: at(40),
      },
      // A legitimate empty match must stay `done`.
      {
        type: 'tool_finished',
        subQuestionId: 'sq2',
        tool: 'chat_search',
        evidenceIds: [],
        latencyMs: 15,
        seq: 5,
        ts: at(45),
      },
    ] as EmittedAgentEvent[];

    const view = events.reduce(applyEvent, startRun('q'));
    const byId = new Map(view.subQuestions.map((sq) => [sq.id, sq]));

    expect(byId.get('sq1')?.status).toBe('failed');
    expect(byId.get('sq1')?.error).toBe('index unavailable');
    expect(byId.get('sq2')?.status).toBe('done');
    expect(byId.get('sq2')?.error).toBeUndefined();

    const callsById = new Map(view.toolCalls.map((call) => [call.subQuestionId, call]));
    expect(callsById.get('sq1')?.error).toBe('index unavailable');
    expect(callsById.get('sq2')?.error).toBeNull();
  });

  it('records a resolved follow-up without overwriting what was asked', () => {
    const view = applyEvent(startRun('Who approved it?'), {
      type: 'followup_resolved',
      original: 'Who approved it?',
      resolved: 'Who approved the new Helios launch date?',
      seq: 1,
      ts: at(10),
    } as EmittedAgentEvent);

    expect(view.question).toBe('Who approved it?');
    expect(view.resolvedQuestion).toEqual({
      original: 'Who approved it?',
      resolved: 'Who approved the new Helios launch date?',
    });
  });

  it('separates memory reads from memory writes', () => {
    const events = [
      { type: 'run_started', runId: 'r1', question: 'q', sessionId: 's-1', seq: 0, ts: at(0) },
      {
        type: 'memory_read',
        refs: [{ id: 'turn-1', kind: 'session_turn', text: 'earlier question — earlier answer' }],
        seq: 1,
        ts: at(10),
      },
      {
        type: 'memory_written',
        refs: [{ id: 'turn-r1', kind: 'session_turn', text: 'this question — this answer' }],
        seq: 2,
        ts: at(20),
      },
    ] as EmittedAgentEvent[];

    const view = events.reduce(applyEvent, startRun('q'));

    // Direction exists on the wire only as the event type.
    expect(view.memory.map((ref) => ref.direction)).toEqual(['read', 'written']);
  });

  it('marks a replay from the leading run_replayed event', () => {
    const view = applyEvent(emptyRun, {
      type: 'run_replayed',
      slug: 'multihop-helios-delay',
      question: 'Why did Helios slip?',
      capturedAt: '2026-09-04T13:28:54.317Z',
      reason: 'requested',
      seq: 0,
      ts: at(0),
    } as EmittedAgentEvent);

    expect(view.replay?.slug).toBe('multihop-helios-delay');
    expect(view.replay?.capturedAt).toBe('2026-09-04T13:28:54.317Z');
  });
});

describe('currentActivity over a recorded run', () => {
  it('names each stage of a run that goes back for a second search', () => {
    const { question, events } = loadFixture('second-hop-board-outcomes');
    const lines: string[] = [];
    let view = startRun(question);
    // The last events end the run, and nothing narrates a finished one.
    for (const event of events) {
      view = applyEvent(view, event);
      if (view.status !== 'streaming') break;
      const line = currentActivity(view).replace(/^Searching .*/, 'Searching');
      if (line !== lines.at(-1)) lines.push(line);
    }

    expect(lines.slice(0, 4)).toEqual([
      'Reading the question',
      'Splitting the question into searches',
      'Searching',
      'Checking whether anything is missing',
    ]);
    expect(lines.filter((line) => line.startsWith('Checking')).length).toBeGreaterThan(1);
    expect(lines.at(-1)).toBe('Writing the answer');
  });
});
