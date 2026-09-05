import type {
  AgentAnswer,
  Citation,
  Complexity,
  EmittedAgentEvent,
  Evidence,
  MemoryRef,
  SubQuestion,
} from './agent-events';

export type RunStatus = 'idle' | 'streaming' | 'finished' | 'failed';

/** One tool invocation, positioned on the timeline by when it actually ran. */
export interface ToolCall {
  key: string;
  subQuestionId: string;
  tool: string;
  input: string;
  /** ms since the first event of the run. */
  startedAtMs: number;
  finishedAtMs: number | null;
  latencyMs: number | null;
  evidenceIds: string[];
  hop: number;
  /** Non-null when the tool threw — the bar is drawn as a failure, not a hit of zero. */
  error: string | null;
}

export interface Reflection {
  gapFound: boolean;
  followUps: SubQuestion[];
  atMs: number;
}

/** Announced by `run_replayed`; its presence is what the honesty banner renders. */
export interface ReplayInfo {
  slug: string;
  capturedAt: string;
  reason: 'requested' | 'quota_exhausted';
}

/** Direction is on the wire only as the event type, so it is kept once both share one list. */
export type MemoryEntry = MemoryRef & { direction: 'read' | 'written' };

/** What `recall` turned a follow-up into, when it had to. */
export interface ResolvedQuestion {
  original: string;
  resolved: string;
}

export interface RunView {
  status: RunStatus;
  runId: string | null;
  /** Taken from `run_started`, never minted client-side. Null on replays. */
  sessionId: string | null;
  question: string;
  /** Set only when `recall` rewrote the question. */
  resolvedQuestion: ResolvedQuestion | null;
  replay: ReplayInfo | null;
  triage: { complexity: Complexity; reasoning: string } | null;
  /** False when triage went straight to retrieval. */
  planned: boolean;
  subQuestions: SubQuestion[];
  toolCalls: ToolCall[];
  evidence: Evidence[];
  reflections: Reflection[];
  memory: MemoryEntry[];
  /** Accumulated `token_delta` text; currently one delta carries the whole answer. */
  streamedText: string;
  answer: AgentAnswer | null;
  citations: Citation[];
  usage: { inputTokens: number; outputTokens: number } | null;
  costUsd: number | null;
  latencyMs: number | null;
  models: string[];
  error: string | null;
  /** Local wall-clock start, so the live latency readout resets per run. */
  startedAtMs: number | null;
  /** Epoch ms of the run's first event; the origin for every timeline offset. */
  originMs: number | null;
  /** ms since the origin at the last event — drives the elapsed readout. */
  elapsedMs: number;
}

export const emptyRun: RunView = {
  status: 'idle',
  runId: null,
  sessionId: null,
  question: '',
  resolvedQuestion: null,
  replay: null,
  triage: null,
  planned: false,
  subQuestions: [],
  toolCalls: [],
  evidence: [],
  reflections: [],
  memory: [],
  streamedText: '',
  answer: null,
  citations: [],
  usage: null,
  costUsd: null,
  latencyMs: null,
  models: [],
  error: null,
  startedAtMs: null,
  originMs: null,
  elapsedMs: 0,
};

/** Carries `sessionId` over so the badge doesn't blink before `run_started` confirms it. */
export function startRun(question: string, sessionId: string | null = null): RunView {
  return { ...emptyRun, status: 'streaming', question, sessionId, startedAtMs: Date.now() };
}

/** Pure and immutable: copying per event is cheap and never renders a half-applied event. */
export function applyEvent(view: RunView, event: EmittedAgentEvent): RunView {
  const eventMs = Date.parse(event.ts);
  const originMs = view.originMs ?? (Number.isNaN(eventMs) ? null : eventMs);
  const offset = originMs === null || Number.isNaN(eventMs) ? 0 : Math.max(eventMs - originMs, 0);

  const base: RunView = {
    ...view,
    originMs,
    elapsedMs: Math.max(view.elapsedMs, offset),
  };

  switch (event.type) {
    case 'run_started':
      return {
        ...base,
        status: 'streaming',
        runId: event.runId,
        sessionId: event.sessionId ?? base.sessionId,
        question: event.question,
      };

    case 'run_replayed':
      return {
        ...base,
        status: 'streaming',
        question: event.question,
        replay: { slug: event.slug, capturedAt: event.capturedAt, reason: event.reason },
      };

    case 'triage_done':
      return { ...base, triage: { complexity: event.complexity, reasoning: event.reasoning } };

    case 'plan_created':
      return {
        ...base,
        planned: true,
        subQuestions: mergeSubQuestions(base.subQuestions, event.subQuestions),
      };

    case 'tool_started': {
      // A simple run never emits `plan_created`, so the sub-question is first seen here.
      const hop = hopFor(base, event.subQuestionId);
      const subQuestions = mergeSubQuestions(base.subQuestions, [
        {
          id: event.subQuestionId,
          text: event.input,
          tool: event.tool,
          status: 'running',
          hop,
        },
      ]);

      return {
        ...base,
        subQuestions,
        toolCalls: [
          ...base.toolCalls,
          {
            key: `${event.subQuestionId}:${base.toolCalls.length}`,
            subQuestionId: event.subQuestionId,
            tool: event.tool,
            input: event.input,
            startedAtMs: offset,
            finishedAtMs: null,
            latencyMs: null,
            evidenceIds: [],
            hop,
            error: null,
          },
        ],
      };
    }

    case 'tool_finished': {
      let closed = false;
      const toolCalls = base.toolCalls.map((call) => {
        if (closed || call.finishedAtMs !== null) return call;
        if (call.subQuestionId !== event.subQuestionId || call.tool !== event.tool) return call;
        closed = true;
        return {
          ...call,
          finishedAtMs: offset,
          latencyMs: event.latencyMs,
          evidenceIds: event.evidenceIds,
          error: event.error ?? null,
        };
      });

      return {
        ...base,
        toolCalls,
        // Empty `evidenceIds` is a legitimate miss; only `error` marks a failed tool.
        subQuestions: markFinished(base.subQuestions, event.subQuestionId, event.error),
      };
    }

    case 'evidence_added':
      return { ...base, evidence: mergeEvidence(base.evidence, event.evidence) };

    case 'reflect_done':
      return {
        ...base,
        reflections: [
          ...base.reflections,
          { gapFound: event.gapFound, followUps: event.followUps, atMs: offset },
        ],
        subQuestions: mergeSubQuestions(base.subQuestions, event.followUps),
      };

    case 'memory_read':
      return { ...base, memory: mergeMemory(base.memory, event.refs, 'read') };

    case 'memory_written':
      return { ...base, memory: mergeMemory(base.memory, event.refs, 'written') };

    case 'followup_resolved':
      // Keep `question` as typed so the rewrite stays visible.
      return {
        ...base,
        resolvedQuestion: { original: event.original, resolved: event.resolved },
      };

    case 'token_delta':
      return { ...base, streamedText: base.streamedText + event.text };

    case 'run_finished':
      return {
        ...base,
        status: 'finished',
        answer: event.answer,
        citations: event.citations,
        usage: event.usage,
        costUsd: event.costUsd,
        latencyMs: event.latencyMs,
        models: event.models ?? [],
        // A run that emitted no `token_delta` still has to show its answer.
        streamedText: base.streamedText || event.answer.text,
      };

    case 'run_failed':
      return { ...base, status: 'failed', error: event.error };

    default:
      return base;
  }
}

/** An unplanned sub-question (simple path) belongs to the round in flight. */
function hopFor(view: RunView, subQuestionId: string): number {
  const known = view.subQuestions.find((sq) => sq.id === subQuestionId);
  return known?.hop ?? view.reflections.length;
}

/** A run can read and later write back the same turn, so merge by id rather than append. */
function mergeMemory(
  current: MemoryEntry[],
  update: MemoryRef[],
  direction: MemoryEntry['direction'],
): MemoryEntry[] {
  const merged = [...current];
  for (const ref of update) {
    const entry: MemoryEntry = { ...ref, direction };
    const index = merged.findIndex((existing) => existing.id === ref.id);
    if (index === -1) merged.push(entry);
    else merged[index] = entry;
  }
  return merged;
}

function mergeSubQuestions(current: SubQuestion[], update: SubQuestion[]): SubQuestion[] {
  const merged = [...current];
  for (const incoming of update) {
    const index = merged.findIndex((sq) => sq.id === incoming.id);
    if (index === -1) merged.push(incoming);
    else merged[index] = { ...merged[index], ...incoming };
  }
  return merged;
}

function markFinished(current: SubQuestion[], id: string, error?: string): SubQuestion[] {
  return current.map((sq) =>
    sq.id === id
      ? { ...sq, status: error ? ('failed' as const) : ('done' as const), ...(error && { error }) }
      : sq,
  );
}

/** Dedupe by `evidenceId`, matching the API's graph state. */
function mergeEvidence(current: Evidence[], update: Evidence[]): Evidence[] {
  const seen = new Set(current.map((e) => e.evidenceId));
  const merged = [...current];
  for (const evidence of update) {
    if (seen.has(evidence.evidenceId)) continue;
    seen.add(evidence.evidenceId);
    merged.push(evidence);
  }
  return merged;
}

/** Retrieval rounds beyond the first. */
export function hopCount(view: RunView): number {
  return view.toolCalls.reduce((highest, call) => Math.max(highest, call.hop), 0);
}

export const RUN_STAGES = ['triage', 'plan', 'retrieve', 'reflect', 'answer'] as const;
export type RunStageId = (typeof RUN_STAGES)[number];
export type RunStageStatus = 'pending' | 'active' | 'done' | 'skipped' | 'failed';

/**
 * Derives the graph's stage from the events seen so far; the contract has no stage field.
 * At most one stage is `active`, and on failure only that stage is marked failed.
 */
export function runStages(view: RunView): Record<RunStageId, RunStageStatus> {
  if (view.status === 'idle') {
    return {
      triage: 'pending',
      plan: 'pending',
      retrieve: 'pending',
      reflect: 'pending',
      answer: 'pending',
    };
  }

  const calls = view.toolCalls;
  const toolsRunning = calls.some((call) => call.finishedAtMs === null);
  const rounds = calls.length === 0 ? 0 : hopCount(view) + 1;
  const lastReflection = view.reflections.at(-1);
  const reflectedThisRound = rounds > 0 && view.reflections.length >= rounds;
  const answering = view.status === 'finished' || view.streamedText.length > 0;

  const triage: RunStageStatus = view.triage ? 'done' : 'active';

  const plan: RunStageStatus = !view.triage
    ? 'pending'
    : view.triage.complexity === 'simple'
      ? 'skipped'
      : view.planned
        ? 'done'
        : 'active';

  const readyToRetrieve = plan === 'done' || plan === 'skipped';

  let retrieve: RunStageStatus;
  if (answering) retrieve = calls.length > 0 ? 'done' : 'skipped';
  else if (toolsRunning) retrieve = 'active';
  else if (calls.length === 0) retrieve = readyToRetrieve ? 'active' : 'pending';
  // A gap was found and its follow-ups have not started yet: retrieval resumes.
  else if (reflectedThisRound && lastReflection?.gapFound) retrieve = 'active';
  else retrieve = 'done';

  let reflect: RunStageStatus;
  if (answering) reflect = view.reflections.length > 0 ? 'done' : 'skipped';
  else if (calls.length === 0 || toolsRunning)
    reflect = view.reflections.length > 0 ? 'done' : 'pending';
  else reflect = reflectedThisRound ? 'done' : 'active';

  let answer: RunStageStatus;
  if (view.status === 'finished') answer = 'done';
  else if (answering) answer = 'active';
  else if (reflectedThisRound && !toolsRunning && !lastReflection?.gapFound) answer = 'active';
  else answer = 'pending';

  const stages: Record<RunStageId, RunStageStatus> = { triage, plan, retrieve, reflect, answer };
  if (view.status !== 'failed') return stages;

  // Stopped or failed: the stage it was in is the one that failed.
  for (const id of RUN_STAGES) {
    if (stages[id] === 'active') stages[id] = 'failed';
  }
  return stages;
}
