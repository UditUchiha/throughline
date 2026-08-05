import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvConfig, McpServerConfig } from './env.schema';

export type LlmProvider = 'gemini' | 'groq' | 'openrouter' | 'ollama';
export type EmbeddingProviderType = 'gemini' | 'ollama' | 'precomputed';

@Injectable()
export class AppConfigService {
  constructor(private readonly configService: ConfigService<EnvConfig, true>) {}

  get port(): number {
    return this.configService.get('PORT', { infer: true });
  }

  // --- LLM ---

  get llmProvider(): LlmProvider {
    return this.configService.get('LLM_PROVIDER', { infer: true });
  }

  get llmApiKey(): string | undefined {
    return this.configService.get('LLM_API_KEY', { infer: true });
  }

  get llmModelFast(): string | undefined {
    return this.configService.get('LLM_MODEL_FAST', { infer: true });
  }

  get llmModelDefault(): string | undefined {
    return this.configService.get('LLM_MODEL_DEFAULT', { infer: true });
  }

  get llmModelDeep(): string | undefined {
    return this.configService.get('LLM_MODEL_DEEP', { infer: true });
  }

  get llmMaxRetries(): number {
    return this.configService.get('LLM_MAX_RETRIES', { infer: true });
  }

  get llmTimeoutMs(): number {
    return this.configService.get('LLM_TIMEOUT_MS', { infer: true });
  }

  get llmFallbackProviders(): LlmProvider[] {
    return this.configService.get('LLM_FALLBACK_PROVIDERS', { infer: true });
  }

  /**
   * Keys for one provider, in try order. A second key for the same vendor beats failing
   * over to another vendor, whose model answers differently. `LLM_API_KEY` only applies to
   * the primary provider; empty means the chain builder skips this provider.
   */
  llmApiKeysFor(provider: LlmProvider): string[] {
    // Ollama is local and unauthenticated; the SDK still wants a non-empty string.
    if (provider === 'ollama') return ['ollama'];

    const own =
      provider === 'gemini'
        ? this.configService.get('GEMINI_API_KEY', { infer: true })
        : provider === 'groq'
          ? this.configService.get('GROQ_API_KEY', { infer: true })
          : this.configService.get('OPENROUTER_API_KEY', { infer: true });

    const raw = own || (provider === this.llmProvider ? this.llmApiKey : undefined);
    return splitKeys(raw);
  }

  llmApiKeyFor(provider: LlmProvider): string | undefined {
    return this.llmApiKeysFor(provider)[0];
  }

  get evalJudgeProvider(): LlmProvider | undefined {
    return this.configService.get('EVAL_JUDGE_PROVIDER', { infer: true });
  }

  get evalJudgeTimeoutMs(): number {
    return this.configService.get('EVAL_JUDGE_TIMEOUT_MS', { infer: true });
  }

  // --- Embedding ---

  get embeddingProvider(): EmbeddingProviderType {
    return this.configService.get('EMBEDDING_PROVIDER', { infer: true });
  }

  /**
   * `EMBEDDING_API_KEY` when set, otherwise the Gemini chat keys. Embeddings need a chain
   * too: if chat fails over and embeddings cannot, retrieval returns nothing while
   * answers keep coming.
   */
  get embeddingApiKeys(): string[] {
    const own = splitKeys(this.configService.get('EMBEDDING_API_KEY', { infer: true }));
    return own.length > 0 ? own : this.llmApiKeysFor('gemini');
  }

  get embeddingApiKey(): string | undefined {
    return splitKeys(this.configService.get('EMBEDDING_API_KEY', { infer: true }))[0];
  }

  get embeddingModel(): string {
    return this.configService.get('EMBEDDING_MODEL', { infer: true });
  }

  get embeddingDimensions(): number {
    return this.configService.get('EMBEDDING_DIMENSIONS', { infer: true });
  }

  get embeddingVectorsPath(): string {
    return this.configService.get('EMBEDDING_VECTORS_PATH', { infer: true });
  }

  // --- Ollama ---

  get ollamaUrl(): string {
    return this.configService.get('OLLAMA_URL', { infer: true });
  }

  get chatModel(): string {
    return this.configService.get('CHAT_MODEL', { infer: true });
  }

  // --- Paths ---

  get databasePath(): string {
    return this.configService.get('DATABASE_PATH', { infer: true });
  }

  get knowledgePath(): string {
    return this.configService.get('KNOWLEDGE_PATH', { infer: true });
  }

  get demoRunsPath(): string {
    return this.configService.get('DEMO_RUNS_PATH', { infer: true });
  }

  get corpusQuestionsPath(): string {
    return this.configService.get('CORPUS_QUESTIONS_PATH', { infer: true });
  }

  // --- Indexing ---

  get reindexIntervalMs(): number {
    return this.configService.get('REINDEX_INTERVAL_MS', { infer: true });
  }

  // --- Retrieval ---

  get topK(): number {
    return this.configService.get('TOP_K', { infer: true });
  }

  get chunkSize(): number {
    return this.configService.get('CHUNK_SIZE', { infer: true });
  }

  get chunkOverlap(): number {
    return this.configService.get('CHUNK_OVERLAP', { infer: true });
  }

  get retrievalDistanceThreshold(): number {
    return this.configService.get('RETRIEVAL_DISTANCE_THRESHOLD', { infer: true });
  }

  // --- Agent ---

  get maxHops(): number {
    return this.configService.get('MAX_HOPS', { infer: true });
  }

  get maxFanOut(): number {
    return this.configService.get('MAX_FAN_OUT', { infer: true });
  }

  get agentTimeoutMs(): number {
    return this.configService.get('AGENT_TIMEOUT_MS', { infer: true });
  }

  // --- Connectors ---

  get demoMode(): boolean {
    return this.configService.get('DEMO_MODE', { infer: true });
  }

  get mcpServers(): McpServerConfig[] {
    return this.configService.get('MCP_SERVERS', { infer: true });
  }

  get mcpDemoVaultPath(): string {
    return this.configService.get('MCP_DEMO_VAULT_PATH', { infer: true });
  }

  get mcpTimeoutMs(): number {
    return this.configService.get('MCP_TIMEOUT_MS', { infer: true });
  }

  // --- Memory ---

  get checkpointRetentionSessions(): number {
    return this.configService.get('CHECKPOINT_RETENTION_SESSIONS', { infer: true });
  }

  get memoryImportanceFloor(): number {
    return this.configService.get('MEMORY_IMPORTANCE_FLOOR', { infer: true });
  }

  get memoryDedupDistance(): number {
    return this.configService.get('MEMORY_DEDUP_DISTANCE', { infer: true });
  }

  get longTermMemory(): boolean {
    return this.configService.get('LONG_TERM_MEMORY', { infer: true });
  }

  get memoryTopK(): number {
    return this.configService.get('MEMORY_TOP_K', { infer: true });
  }

  get memoryRecallDistance(): number {
    return this.configService.get('MEMORY_RECALL_DISTANCE', { infer: true });
  }

  get memoryTtlDays(): number {
    return this.configService.get('MEMORY_TTL_DAYS', { infer: true });
  }

  get memoryConsolidationIntervalMs(): number {
    return this.configService.get('MEMORY_CONSOLIDATION_INTERVAL_MS', { infer: true });
  }

  // --- Public surface ---

  get rateLimitEnabled(): boolean {
    return this.configService.get('RATE_LIMIT_ENABLED', { infer: true });
  }

  get rateLimitWindowMs(): number {
    return this.configService.get('RATE_LIMIT_WINDOW_MS', { infer: true });
  }

  get rateLimitMaxAsks(): number {
    return this.configService.get('RATE_LIMIT_MAX_ASKS', { infer: true });
  }

  get rateLimitMaxSearches(): number {
    return this.configService.get('RATE_LIMIT_MAX_SEARCHES', { infer: true });
  }

  get adminToken(): string | undefined {
    return this.configService.get('ADMIN_TOKEN', { infer: true });
  }

  get trustProxyHops(): number {
    return this.configService.get('TRUST_PROXY_HOPS', { infer: true });
  }

  get quotaFallbackCooldownMs(): number {
    return this.configService.get('QUOTA_FALLBACK_COOLDOWN_MS', { infer: true });
  }

  // --- Observability ---

  get traceRetentionRuns(): number {
    return this.configService.get('TRACE_RETENTION_RUNS', { infer: true });
  }

  get langsmithTracing(): boolean {
    return this.configService.get('LANGSMITH_TRACING', { infer: true });
  }

  get langsmithApiKey(): string | undefined {
    return this.configService.get('LANGSMITH_API_KEY', { infer: true });
  }

  get langsmithProject(): string {
    return this.configService.get('LANGSMITH_PROJECT', { infer: true });
  }

  get langsmithEndpoint(): string {
    return this.configService.get('LANGSMITH_ENDPOINT', { infer: true });
  }
}

// Tolerates stray whitespace and trailing commas from values pasted into dashboards.
function splitKeys(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((key) => key.trim())
    .filter(Boolean);
}
