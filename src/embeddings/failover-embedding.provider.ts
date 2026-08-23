import { Logger } from '@nestjs/common';
import { isRetryableProviderError } from '../common/retryable-provider-error';
import type { EmbeddingProvider } from './embedding.types';

// Thrown rather than returning nothing: empty retrieval would let the agent answer from no evidence.
export class AllEmbeddingKeysFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AllEmbeddingKeysFailedError';
  }
}

/**
 * Tries each embedding credential in order, like FailoverLlmService. If chat fails over
 * and embeddings cannot, runs keep answering over empty evidence.
 */
export class FailoverEmbeddingProvider implements EmbeddingProvider {
  private readonly logger = new Logger(FailoverEmbeddingProvider.name);

  constructor(private readonly providers: (EmbeddingProvider & { label: string })[]) {
    if (providers.length === 0) {
      throw new Error('No embedding credential is configured.');
    }
    this.logger.log(`Embedding chain: ${providers.map((p) => p.label).join(' → ')}`);
  }

  // Every hop is the same model; the index_meta guard catches any mismatch at boot.
  get dimensions(): number {
    return this.providers[0].dimensions;
  }

  get modelId(): string {
    return this.providers[0].modelId;
  }

  async embed(texts: string[], signal?: AbortSignal): Promise<number[][]> {
    if (texts.length === 0) return [];

    const failures: string[] = [];

    for (const [index, provider] of this.providers.entries()) {
      try {
        const vectors = await provider.embed(texts, signal);
        if (index > 0) {
          this.logger.log(`Embedded by fallback credential "${provider.label}"`);
        }
        return vectors;
      } catch (error) {
        if (!isRetryableProviderError(error)) throw error;

        failures.push(`${provider.label}: ${errorMessage(error)}`);
        const next = this.providers[index + 1];
        this.logger.warn(
          next
            ? `Embedding credential "${provider.label}" unavailable, falling back to "${next.label}"`
            : `Embedding credential "${provider.label}" unavailable and no fallback remains`,
        );
      }
    }

    throw new AllEmbeddingKeysFailedError(
      `Every configured embedding credential failed:\n${failures.map((f) => `  - ${f}`).join('\n')}`,
    );
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
