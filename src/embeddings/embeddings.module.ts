import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module';
import { AppConfigService } from '../config/app-config.service';
import { EMBEDDING_SERVICE } from './embedding.types';
import { OllamaEmbeddingsService } from './ollama-embeddings.service';
import { GeminiEmbeddingProvider } from './gemini-embedding.provider';
import { FailoverEmbeddingProvider } from './failover-embedding.provider';
import { PrecomputedEmbeddingProvider } from './precomputed-embedding.provider';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: EMBEDDING_SERVICE,
      useFactory: (config: AppConfigService) => {
        switch (config.embeddingProvider) {
          case 'gemini': {
            // One client per key so retrieval survives a rate-limited credential.
            const keys = config.embeddingApiKeys;
            if (keys.length <= 1) return new GeminiEmbeddingProvider(config);

            return new FailoverEmbeddingProvider(
              keys.map(
                (key, index) => new GeminiEmbeddingProvider(config, key, `gemini#${index + 1}`),
              ),
            );
          }
          case 'ollama':
            return new OllamaEmbeddingsService(config);
          case 'precomputed':
            return new PrecomputedEmbeddingProvider(config);
          default: {
            const unhandled: never = config.embeddingProvider;
            throw new Error(`Unknown EMBEDDING_PROVIDER: ${String(unhandled)}`);
          }
        }
      },
      inject: [AppConfigService],
    },
  ],
  exports: [EMBEDDING_SERVICE],
})
export class EmbeddingsModule {}
