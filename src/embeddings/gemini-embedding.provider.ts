import { Injectable, Logger } from '@nestjs/common';
import OpenAI from 'openai';
import { AppConfigService } from '../config/app-config.service';
import { embeddingModelId, type EmbeddingProvider } from './embedding.types';

@Injectable()
export class GeminiEmbeddingProvider implements EmbeddingProvider {
  private readonly logger = new Logger(GeminiEmbeddingProvider.name);
  private readonly client: OpenAI;
  private readonly model: string;
  readonly dimensions: number;

  constructor(
    private readonly config: AppConfigService,
    // Supplied when several keys become several clients; otherwise resolved from config.
    explicitKey?: string,
    readonly label: string = 'gemini',
  ) {
    // llmApiKeyFor takes the first of a comma-separated list and also reads GEMINI_API_KEY.
    const apiKey = explicitKey ?? this.config.embeddingApiKey ?? this.config.llmApiKeyFor('gemini');
    if (!apiKey) {
      throw new Error(
        'EMBEDDING_API_KEY (or GEMINI_API_KEY / LLM_API_KEY as fallback) is required when EMBEDDING_PROVIDER=gemini',
      );
    }

    this.client = new OpenAI({
      baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      apiKey,
      // A full reindex is ~170 sequential calls against a per-minute rate limit.
      maxRetries: this.config.llmMaxRetries,
    });
    this.model = this.config.embeddingModel;
    this.dimensions = this.config.embeddingDimensions;
    this.logger.log(`Embedding provider: ${this.label} (${this.model}, ${this.dimensions}d)`);
  }

  get modelId(): string {
    return embeddingModelId('gemini', this.model);
  }

  async embed(texts: string[], signal?: AbortSignal): Promise<number[][]> {
    if (texts.length === 0) return [];

    const start = Date.now();
    const response = await this.client.embeddings.create(
      {
        model: this.model,
        input: texts,
        dimensions: this.dimensions,
      },
      { signal },
    );

    const embeddings = response.data.map((d) => d.embedding);
    this.logger.debug(`Embedded ${texts.length} text(s) in ${Date.now() - start}ms`);
    return embeddings;
  }
}
