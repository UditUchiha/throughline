import { Annotation } from '@langchain/langgraph';
import type {
  AgentAnswer,
  Complexity,
  Evidence,
  MemoryRef,
  SessionTurn,
  SubQuestion,
} from './agent.types';
import type { AgentEvent } from './events';

// Kept small: the saver serialises the whole channel on every superstep of a run.
const MAX_SESSION_TURNS = 8;

// Merged by id so a node can return just the sub-questions it touched.
function mergeSubQuestions(current: SubQuestion[], update: SubQuestion[]): SubQuestion[] {
  const byId = new Map(current.map((sq) => [sq.id, sq]));
  for (const sq of update) {
    byId.set(sq.id, { ...byId.get(sq.id), ...sq });
  }
  return [...byId.values()];
}

// Deduped by evidenceId so citation numbering stays stable and a passage is sent once.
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

function append<T>(current: T[], update: T[]): T[] {
  return [...current, ...update];
}

function replace<T>(_current: T, update: T): T {
  return update;
}

/**
 * A channel cleared at the start of each turn. A session is one checkpointed
 * thread and these reducers merge or append, so `null` (not `[]`, which means
 * "append nothing") is the reset signal, sent by {@link NEW_TURN_RESET}.
 */
function perTurn<TValue>(merge: (current: TValue, update: TValue) => TValue, empty: () => TValue) {
  return {
    reducer: (current: TValue, update: TValue | null): TValue =>
      update === null ? empty() : merge(current, update),
    default: empty,
  };
}

export const AgentStateAnnotation = Annotation.Root({
  /** The standalone form: `recall` rewrites a follow-up before any other node reads it. */
  question: Annotation<string>,
  /** As typed; recorded on the turn. */
  askedQuestion: Annotation<string>,
  sessionId: Annotation<string>,
  runId: Annotation<string>,

  complexity: Annotation<Complexity, Complexity | null>(
    perTurn<Complexity>(replace, () => 'complex'),
  ),

  subQuestions: Annotation<SubQuestion[], SubQuestion[] | null>(
    perTurn(mergeSubQuestions, () => []),
  ),

  evidence: Annotation<Evidence[], Evidence[] | null>(perTurn(mergeEvidence, () => [])),

  memoryUsed: Annotation<MemoryRef[], MemoryRef[] | null>(perTurn(append, () => [])),

  hops: Annotation<number, number | null>(perTurn<number>(replace, () => 0)),

  answer: Annotation<AgentAnswer | null, AgentAnswer | null>(
    // Safe to use null as the reset only because no node returns a null answer.
    perTurn<AgentAnswer | null>(replace, () => null),
  ),

  events: Annotation<AgentEvent[], AgentEvent[] | null>(perTurn(append, () => [])),

  /** The session's conversation, oldest first: the one channel that outlives a turn. */
  turns: Annotation<SessionTurn[], SessionTurn[]>({
    reducer: (current, update) => [...current, ...update].slice(-MAX_SESSION_TURNS),
    default: () => [],
  }),
});

export type AgentState = typeof AgentStateAnnotation.State;
export type AgentStateUpdate = typeof AgentStateAnnotation.Update;

// Sent with every turn's input. A new per-turn channel must be added here, or
// turn two inherits turn one's value.
export const NEW_TURN_RESET = {
  complexity: null,
  subQuestions: null,
  evidence: null,
  memoryUsed: null,
  hops: null,
  answer: null,
  events: null,
} as const satisfies Partial<AgentStateUpdate>;
