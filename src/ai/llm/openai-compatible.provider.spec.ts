import type { AppConfigService } from '../../config/app-config.service';
import type { LangSmithTracing } from '../../observability/langsmith-tracing.service';
import type { UsageService } from '../../observability/usage.service';
import { OpenAICompatibleProvider } from './openai-compatible.provider';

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
      llmMaxRetries: 0,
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
});
