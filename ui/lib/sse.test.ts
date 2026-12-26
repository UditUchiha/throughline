import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EmittedAgentEvent } from './agent-events';
import { readEventStream } from './sse';

const FIXTURE_DIR = join(__dirname, '..', '..', 'fixtures', 'runs');

/** The framing `AgentController.openEventStream` writes. */
function frame(event: EmittedAgentEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

function streamOf(text: string, chunkBytes: number): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += chunkBytes) {
        controller.enqueue(bytes.slice(i, i + chunkBytes));
      }
      controller.close();
    },
  });
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<EmittedAgentEvent[]> {
  const events: EmittedAgentEvent[] = [];
  for await (const event of readEventStream(stream)) events.push(event);
  return events;
}

describe('readEventStream', () => {
  // A type the parser does not know is dropped without an error, so this also catches contract drift.
  it('returns every event of every recorded run, however the bytes are split', async () => {
    for (const file of readdirSync(FIXTURE_DIR).filter((name) => name.endsWith('.json'))) {
      const { events } = JSON.parse(readFileSync(join(FIXTURE_DIR, file), 'utf8')) as {
        events: EmittedAgentEvent[];
      };
      // 7 is odd and small, so frames, field names and multi-byte dashes all get cut.
      for (const size of [7, 4096]) {
        expect(await collect(streamOf(events.map(frame).join(''), size)), file).toEqual(events);
      }
    }
  });

  it('skips a malformed frame and an unknown event type, and keeps going', async () => {
    const good = { type: 'token_delta', text: 'ok', seq: 1, ts: '2026-09-04T00:00:00.000Z' };
    const text =
      'data: {not json\n\n' +
      'data: {"type":"added_later","seq":0,"ts":"x"}\n\n' +
      frame(good as EmittedAgentEvent);
    expect(await collect(streamOf(text, 16))).toEqual([good]);
  });
});
