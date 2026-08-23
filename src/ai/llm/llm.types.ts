import type { LlmProvider } from '../../config/app-config.service';

export type ChatTier = 'fast' | 'default' | 'deep';

export interface ChatOptions {
  system?: string;
  temperature?: number;
  maxTokens?: number;
  tier?: ChatTier;
  jsonSchema?: Record<string, unknown>;
  signal?: AbortSignal;
  // Overrides LLM_TIMEOUT_MS for one call, e.g. a judge that is slow by design.
  timeoutMs?: number;
}

export interface ChatResult {
  text: string;
  // The provider that served the call; after failover not necessarily the primary.
  provider: LlmProvider;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
  latencyMs: number;
  costUsd: number | null;
}

export interface LlmService {
  chat(messages: ChatMessage[], options?: ChatOptions): Promise<ChatResult>;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}
