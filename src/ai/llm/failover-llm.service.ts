import { Logger } from '@nestjs/common';
import { isRetryableProviderError } from '../../common/retryable-provider-error';
import type { ChatMessage, ChatOptions, ChatResult, LlmService } from './llm.types';
import { QuotaExceededError, type OpenAICompatibleProvider } from './openai-compatible.provider';

/**
 * Every provider refused. `quotaOnly` arms the replay fallback; an outage must not,
 * or a broken system would be presented as a working demo.
 */
export class AllProvidersFailedError extends Error {
  constructor(
    message: string,
    readonly quotaOnly: boolean,
  ) {
    super(message);
    this.name = 'AllProvidersFailedError';
  }
}

/**
 * Tries each provider hop in order until one answers. Fails over on quota, 5xx and
 * connection errors; rethrows anything else, since a bad request fails on every hop.
 */
export class FailoverLlmService implements LlmService {
  private readonly logger = new Logger(FailoverLlmService.name);

  constructor(private readonly providers: OpenAICompatibleProvider[]) {
    if (providers.length === 0) {
      throw new Error(
        'No LLM provider is configured. Set LLM_PROVIDER and its API key (or LLM_API_KEY).',
      );
    }
    const names = providers.map((p) => p.label);
    this.logger.log(
      names.length > 1 ? `LLM chain: ${names.join(' → ')}` : `LLM provider: ${names[0]}`,
    );
  }

  async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<ChatResult> {
    const failures: string[] = [];
    let quotaOnly = true;

    for (const [index, provider] of this.providers.entries()) {
      try {
        const result = await provider.chat(messages, options);
        if (index > 0) {
          this.logger.log(`Served by fallback provider "${provider.label}"`);
        }
        return result;
      } catch (error) {
        if (!isRetryableOnAnotherProvider(error)) throw error;

        if (!(error instanceof QuotaExceededError)) quotaOnly = false;
        failures.push(`${provider.label}: ${errorMessage(error)}`);
        const next = this.providers[index + 1];
        this.logger.warn(
          next
            ? `Provider "${provider.label}" unavailable, falling back to "${next.label}"`
            : `Provider "${provider.label}" unavailable and no fallback remains`,
        );
      }
    }

    throw new AllProvidersFailedError(
      `Every configured LLM provider failed:\n${failures.map((f) => `  - ${f}`).join('\n')}`,
      quotaOnly,
    );
  }
}

function isRetryableOnAnotherProvider(error: unknown): boolean {
  if (error instanceof QuotaExceededError) return true;
  return isRetryableProviderError(error);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
