import type { CorpusSource, EmittedAgentEvent } from './agent-events';
import { readEventStream } from './sse';

/** Absolute: the UI and API deploy separately, so production is always cross-origin. */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5000').replace(
  /\/$/,
  '',
);

/**
 * Hand-kept mirror of `src/agent/examples/example-question.ts`; no test catches drift.
 * `QuestionCategory` must stay open so a category the API adds renders under its raw name.
 */
export const KNOWN_CATEGORIES = [
  'single-hop',
  'multi-hop',
  'temporal',
  'distractor',
  'chained',
  'unanswerable',
  'adversarial',
] as const;

export type KnownCategory = (typeof KNOWN_CATEGORIES)[number];
export type QuestionCategory = KnownCategory | (string & {});

/** One entry of `GET /agent/examples` — a projection of `corpus/questions.yaml`. */
export interface ExampleQuestion {
  id: string;
  question: string;
  category: QuestionCategory;
  requiredSources: CorpusSource[];
  minHops: number;
  expectedAbstention: boolean;
  /** Present when a recorded run exists for `?demo=1`. */
  demoSlug?: string;
}

/** `GET /agent/sources`: what a question can be answered from. */
export interface SourcesResponse {
  sources: { source: CorpusSource; documents: number }[];
  connectors: { name: string; source: CorpusSource; tools: string[]; sample: boolean }[];
}

/** One result of `GET /knowledge/search`. `distance` is L2: lower is closer. */
export interface DocumentMatch {
  chunkId: number;
  articleTitle: string;
  text: string;
  distance: number;
  source: CorpusSource | null;
  docId: string | null;
}

/** Hand-kept mirror of `src/common/types/trace.types.ts`, only the fields the UI reads. */
export interface RunSpan {
  spanId: string;
  parentSpanId: string | null;
  name: string;
  kind: 'run' | 'node' | 'tool' | 'llm';
  startedAt: string;
  durationMs: number;
  error: string | null;
  attributes: Record<string, unknown>;
}

export interface StoredRun {
  runId: string;
  question: string;
  startedAt: string;
  status: 'finished' | 'failed';
  latencyMs: number;
  answer: { text: string } | null;
  usage: { inputTokens: number; outputTokens: number };
  costUsd: number | null;
  models: string[];
  events: EmittedAgentEvent[];
  error: string | null;
}

/** Keeps the HTTP status so the page can tell a rate limit (429) from a server that is down. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, { signal });
  if (!response.ok) {
    throw new ApiError(response.status, await describeHttpError(response));
  }
  return (await response.json()) as T;
}

export async function fetchExamples(signal?: AbortSignal): Promise<ExampleQuestion[]> {
  return (
    (await getJson<{ questions?: ExampleQuestion[] }>('/agent/examples', signal)).questions ?? []
  );
}

export function fetchSources(signal?: AbortSignal): Promise<SourcesResponse> {
  return getJson('/agent/sources', signal);
}

/** `GET /agent/runs/:runId`: a finished live run, with the timing of each step beside it. */
export function fetchRun(
  runId: string,
  signal?: AbortSignal,
): Promise<{ run: StoredRun; spans: RunSpan[] }> {
  return getJson(`/agent/runs/${encodeURIComponent(runId)}`, signal);
}

export async function searchDocuments(
  query: string,
  signal?: AbortSignal,
): Promise<DocumentMatch[]> {
  const path = `/knowledge/search?q=${encodeURIComponent(query)}`;
  return (await getJson<{ results: DocumentMatch[] }>(path, signal)).results;
}

/** Starts a run and yields its events. */
export async function* askStream(
  question: string,
  options: { sessionId?: string; signal?: AbortSignal } = {},
): AsyncGenerator<EmittedAgentEvent> {
  const response = await fetch(`${API_URL}/agent/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ question, sessionId: options.sessionId }),
    signal: options.signal,
  });

  if (!response.ok) {
    // Validation and rate limiting run before the stream opens, so this is a plain JSON error.
    throw new ApiError(response.status, await describeHttpError(response));
  }
  if (!response.body) throw new Error('The API returned no response body.');

  yield* readEventStream(response.body, options.signal);
}

async function describeHttpError(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null && 'message' in body) {
      const { message } = body as { message: unknown };
      return Array.isArray(message) ? message.join('; ') : String(message);
    }
  } catch {
    // Fall through to the status line.
  }
  return `The API returned ${response.status} ${response.statusText}.`;
}
