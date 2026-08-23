import { Logger, Module } from '@nestjs/common';
import { ConfigModule } from '../../config/config.module';
import { AppConfigService, type LlmProvider } from '../../config/app-config.service';
import { FailoverLlmService } from './failover-llm.service';
import { LLM_SERVICE } from './llm.constants';
import { OpenAICompatibleProvider } from './openai-compatible.provider';
import { ObservabilityModule } from '../../observability/observability.module';
import { LangSmithTracing } from '../../observability/langsmith-tracing.service';
import { UsageService } from '../../observability/usage.service';

/**
 * Primary provider, then LLM_FALLBACK_PROVIDERS, one hop per key:
 * `GEMINI_API_KEY=a,b` + `groq` gives gemini#1 → gemini#2 → groq. A keyless fallback is
 * skipped with a warning; a keyless primary fails the boot.
 */
function buildProviderChain(
  config: AppConfigService,
  usage: UsageService,
  tracing: LangSmithTracing,
): OpenAICompatibleProvider[] {
  const logger = new Logger('LlmModule');
  const primary = config.llmProvider;

  const primaryKeys = config.llmApiKeysFor(primary);
  if (primaryKeys.length === 0) {
    throw new Error(
      `No API key for LLM_PROVIDER=${primary}. Set ${primary.toUpperCase()}_API_KEY or LLM_API_KEY.`,
    );
  }

  const hops = (provider: LlmProvider, keys: string[], isPrimary: boolean) =>
    keys.map(
      (key, index) =>
        new OpenAICompatibleProvider(
          config,
          provider,
          key,
          isPrimary,
          usage,
          tracing,
          keys.length > 1 ? `${provider}#${index + 1}` : provider,
        ),
    );

  const chain = hops(primary, primaryKeys, true);
  const seen = new Set<LlmProvider>([primary]);

  for (const fallback of config.llmFallbackProviders) {
    if (seen.has(fallback)) continue;
    seen.add(fallback);

    const keys = config.llmApiKeysFor(fallback);
    if (keys.length === 0) {
      logger.warn(
        `Skipping fallback provider "${fallback}": no ${fallback.toUpperCase()}_API_KEY configured`,
      );
      continue;
    }
    chain.push(...hops(fallback, keys, false));
  }

  return chain;
}

@Module({
  imports: [ConfigModule, ObservabilityModule],
  providers: [
    {
      provide: LLM_SERVICE,
      useFactory: (config: AppConfigService, usage: UsageService, tracing: LangSmithTracing) =>
        new FailoverLlmService(buildProviderChain(config, usage, tracing)),
      inject: [AppConfigService, UsageService, LangSmithTracing],
    },
  ],
  exports: [LLM_SERVICE],
})
export class LlmModule {}
