import type { AgentEventType, EmittedAgentEvent } from './agent-events';

/**
 * Hand-rolled because `EventSource` only issues GETs and the question travels in a POST body.
 * The event type is repeated inside the JSON, so only `data:` lines are parsed.
 */
export async function* readEventStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<EmittedAgentEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      if (signal?.aborted) return;
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // Frames end at a blank line; the remainder is completed by the next chunk.
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        // Checked per frame: one chunk often holds several events.
        if (signal?.aborted) return;
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const event = parseFrame(frame);
        if (event) yield event;
        boundary = buffer.indexOf('\n\n');
      }
    }
  } finally {
    // Release the connection when the consumer stops early, e.g. on a second question.
    await reader.cancel().catch(() => undefined);
  }
}

const KNOWN_EVENT_TYPES = new Set<string>([
  'run_started',
  'run_replayed',
  'triage_done',
  'plan_created',
  'tool_started',
  'tool_finished',
  'evidence_added',
  'reflect_done',
  'memory_read',
  'memory_written',
  'followup_resolved',
  'token_delta',
  'run_finished',
  'run_failed',
] satisfies AgentEventType[]);

function parseFrame(frame: string): EmittedAgentEvent | null {
  const data = frame
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())
    .join('\n');

  if (!data) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    // Drop a malformed frame rather than tear down the run.
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null) return null;
  const candidate = parsed as { type?: unknown; seq?: unknown; ts?: unknown };

  // The contract is append-only, so an older UI will meet event types it doesn't know.
  if (typeof candidate.type !== 'string' || !KNOWN_EVENT_TYPES.has(candidate.type)) return null;
  if (typeof candidate.seq !== 'number' || typeof candidate.ts !== 'string') return null;

  return parsed as EmittedAgentEvent;
}
