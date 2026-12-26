import type { AppConfigService } from '../../config/app-config.service';
import type { LangSmithTracing } from '../../observability/langsmith-tracing.service';
import type { UsageService } from '../../observability/usage.service';
import { OpenAICompatibleProvider, QuotaExceededError } from './openai-compatible.provider';

// Runs the real SDK against a stubbed fetch: its request-option validation is what a
// mocked client cannot catch.
describe('OpenAICompatibleProvider request options', () => {
  const completion = {
    id: 'c1',
    object: 'chat.completion',
    created: 0,
    model: 'gemini-3.5-flash-lite',
    choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  };
  const realFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = jest.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify(completion), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    ) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  function provider() {
    const config = {
      ollamaUrl: 'http://localhost:11434',
      llmMaxRetries: 2,
      llmTimeoutMs: 10_000,
    } as unknown as AppConfigService;
    const usage = { costOf: () => 0 } as unknown as UsageService;
    const tracing = { wrapClient: <T>(client: T) => client } as unknown as LangSmithTracing;
    return new OpenAICompatibleProvider(config, 'gemini', 'key', false, usage, tracing);
  }

  it('sends a call with no timeout override', async () => {
    await expect(provider().chat([{ role: 'user', content: 'hi' }])).resolves.toMatchObject({
      text: 'ok',
    });
  });

  it('accepts a per-call timeout override', async () => {
    await expect(
      provider().chat([{ role: 'user', content: 'hi' }], { timeoutMs: 90_000 }),
    ).resolves.toMatchObject({ text: 'ok' });
  });

  describe('retries', () => {
    const ask = (options = {}) => provider().chat([{ role: 'user', content: 'hi' }], options);
    const json = { 'content-type': 'application/json' };
    const ok = () => new Response(JSON.stringify(completion), { headers: json });
    const refuse = (status: number, headers = {}) =>
      new Response(JSON.stringify({ error: { message: 'no' } }), { status, headers });

    function respond(...responses: Response[]) {
      const fetchMock = jest.fn<Promise<Response>, [string, { body: string }]>(() =>
        Promise.resolve(responses.shift() ?? ok()),
      );
      globalThis.fetch = fetchMock as typeof fetch;
      return fetchMock;
    }

    it('reports a spent quota at once instead of sleeping through a long Retry-After', async () => {
      const fetchMock = respond(refuse(429, { 'retry-after': '3600' }));

      await expect(ask()).rejects.toBeInstanceOf(QuotaExceededError);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('waits out a short one, and retries an overloaded provider', async () => {
      const fetchMock = respond(refuse(429, { 'retry-after': '0' }), refuse(503));

      await expect(ask()).resolves.toMatchObject({ text: 'ok' });
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('stops waiting when the run is cancelled', async () => {
      const fetchMock = respond(refuse(429, { 'retry-after': '9' }));

      await expect(ask({ signal: AbortSignal.timeout(50) })).rejects.toThrow(/abort/i);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('drops the schema, not the call, when the provider rejects structured output', async () => {
      const fetchMock = respond(refuse(400));

      await expect(ask({ jsonSchema: { type: 'object' } })).resolves.toMatchObject({ text: 'ok' });
      const bodies = fetchMock.mock.calls.map(([, init]) => init.body.includes('response_format'));
      expect(bodies).toEqual([true, false]);
    });
  });
});
