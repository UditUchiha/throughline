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

/** One tool invocation. */
export interface ToolCall {
  key: string;
  subQuestionId: string;
  tool: string;
  input: string;
  startedAtMs: number;
  /** Null until the call finishes. */
  latencyMs: number | null;
  evidenceIds: string[];
  hop: number;
  /** Non-null when the tool threw, which is not the same as finding nothing. */
  error: string | null;
}

export interface Reflection {
  gapFound: boolean;
  atMs: number;
}

/** Announced by `run_replayed`; its presence is what labels an answer as recorded. */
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
  question: string;
  /** Set only when `recall` rewrote the question. */
  resolvedQuestion: ResolvedQuestion | null;
  replay: ReplayInfo | null;
  /** Server clock at `run_started`. Every other `…AtMs` counts from it. */
  originMs: number | null;
  triage: { complexity: Complexity; reasoning: string; atMs: number } | null;
  /** Null when triage went straight to retrieval. */
  plannedAtMs: number | null;
  subQuestions: SubQuestion[];
  toolCalls: ToolCall[];
  evidence: Evidence[];
  reflections: Reflection[];
  memory: MemoryEntry[];
  /** Accumulated `token_delta` text; currently one delta carries the whole answer. */
  streamedText: string;
  answeredAtMs: number | null;
  answer: AgentAnswer | null;
  citations: Citation[];
  usage: { inputTokens: number; outputTokens: number } | null;
  costUsd: number | null;
  latencyMs: number | null;
  models: string[];
  error: string | null;
  /** Local wall-clock start: the origin of the elapsed readout, and what tells two runs apart. */
  startedAtMs: number | null;
}

export const emptyRun: RunView = {
  status: 'idle',
  runId: null,
  question: '',
  resolvedQuestion: null,
  replay: null,
  originMs: null,
  triage: null,
  plannedAtMs: null,
  subQuestions: [],
  toolCalls: [],
  evidence: [],
  reflections: [],
  memory: [],
  streamedText: '',
  answeredAtMs: null,
  answer: null,
  citations: [],
  usage: null,
  costUsd: null,
  latencyMs: null,
  models: [],
  error: null,
  startedAtMs: null,
};

export function startRun(question: string): RunView {
  return { ...emptyRun, status: 'streaming', question, startedAtMs: Date.now() };
}

/** Pure and immutable: copying per event is cheap and never renders a half-applied event. */
export function applyEvent(view: RunView, event: EmittedAgentEvent): RunView {
  const atMs = view.originMs === null ? 0 : Date.parse(event.ts) - view.originMs;
  switch (event.type) {
    case 'run_started':
      return {
        ...view,
        status: 'streaming',
        runId: event.runId,
        question: event.question,
        originMs: Date.parse(event.ts),
      };

    case 'run_replayed':
      return {
        ...view,
        status: 'streaming',
        question: event.question,
        replay: { slug: event.slug, capturedAt: event.capturedAt, reason: event.reason },
      };

    case 'triage_done':
      return {
        ...view,
        triage: { complexity: event.complexity, reasoning: event.reasoning, atMs },
      };

    case 'plan_created':
      return {
        ...view,
        plannedAtMs: atMs,
        subQuestions: mergeSubQuestions(view.subQuestions, event.subQuestions),
      };

    case 'tool_started': {
      // A simple run never emits `plan_created`, so the sub-question is first seen here.
      const hop = hopFor(view, event.subQuestionId);
      const subQuestions = mergeSubQuestions(view.subQuestions, [
        {
          id: event.subQuestionId,
          text: event.input,
          tool: event.tool,
          status: 'running',
          hop,
        },
      ]);

      return {
        ...view,
        subQuestions,
        toolCalls: [
          ...view.toolCalls,
          {
            key: `${event.subQuestionId}:${view.toolCalls.length}`,
            subQuestionId: event.subQuestionId,
            tool: event.tool,
            input: event.input,
            startedAtMs: atMs,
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
      const toolCalls = view.toolCalls.map((call) => {
        if (closed || call.latencyMs !== null) return call;
        if (call.subQuestionId !== event.subQuestionId || call.tool !== event.tool) return call;
        closed = true;
        return {
          ...call,
          latencyMs: event.latencyMs,
          evidenceIds: event.evidenceIds,
          error: event.error ?? null,
        };
      });

      return {
        ...view,
        toolCalls,
        // Empty `evidenceIds` is a legitimate miss; only `error` marks a failed tool.
        subQuestions: markFinished(view.subQuestions, event.subQuestionId, event.error),
      };
    }

    case 'evidence_added':
      return { ...view, evidence: mergeEvidence(view.evidence, event.evidence) };

    case 'reflect_done':
      return {
        ...view,
        reflections: [...view.reflections, { gapFound: event.gapFound, atMs }],
        subQuestions: mergeSubQuestions(view.subQuestions, event.followUps),
      };

    case 'memory_read':
      return { ...view, memory: mergeMemory(view.memory, event.refs, 'read') };

    case 'memory_written':
      return { ...view, memory: mergeMemory(view.memory, event.refs, 'written') };

    case 'followup_resolved':
      // Keep `question` as typed so the rewrite stays visible.
      return {
        ...view,
        resolvedQuestion: { original: event.original, resolved: event.resolved },
      };

    case 'token_delta':
      return {
        ...view,
        streamedText: view.streamedText + event.text,
        answeredAtMs: view.answeredAtMs ?? atMs,
      };

    case 'run_finished':
      return {
        ...view,
        status: 'finished',
        answer: event.answer,
        citations: event.citations,
        usage: event.usage,
        costUsd: event.costUsd,
        latencyMs: event.latencyMs,
        models: event.models ?? [],
        // A run that emitted no `token_delta` still has to show its answer.
        streamedText: view.streamedText || event.answer.text,
        answeredAtMs: view.answeredAtMs ?? atMs,
      };

    case 'run_failed':
      return { ...view, status: 'failed', error: event.error };

    default:
      return view;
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
