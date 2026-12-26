import type { ChatTier } from './llm.types';
import type { AppConfigService, LlmProvider } from '../../config/app-config.service';

type TierMap = Record<ChatTier, string>;

// Providers retire model ids, and a stale one only fails (404) at call time.
const PROVIDER_TIERS: Record<LlmProvider, TierMap> = {
  gemini: {
    fast: 'gemini-3.5-flash-lite',
    default: 'gemini-3.5-flash',
    // Pro models 429 on the free tier; a billed key can set LLM_MODEL_DEEP instead.
    deep: 'gemini-3.5-flash',
  },
  groq: {
    // Must support strict json_schema, which every node relies on; groq/compound* does not.
    fast: 'openai/gpt-oss-20b',
    default: 'openai/gpt-oss-120b',
    deep: 'openai/gpt-oss-120b',
  },
  openrouter: {
    // Unverified against a live key.
    fast: 'meta-llama/llama-3.1-8b-instruct:free',
    default: 'meta-llama/llama-3.3-70b-instruct',
    deep: 'meta-llama/llama-3.3-70b-instruct',
  },
  ollama: {
    fast: 'qwen3.5:9b',
    default: 'qwen3.5:9b',
    deep: 'qwen3.5:9b',
  },
  openai: {
    fast: 'gpt-6-luna',
    default: 'gpt-6.2-sol',
    deep: 'gpt-6.2-sol',
  },
};

const FIXED_BASE_URLS: Record<Exclude<LlmProvider, 'ollama' | 'openai'>, string> = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
};

export function resolveModel(
  provider: LlmProvider,
  tier: ChatTier,
  overrides: { fast?: string; default?: string; deep?: string },
): string {
  return overrides[tier] ?? PROVIDER_TIERS[provider][tier];
}

export function resolveBaseUrl(
  provider: LlmProvider,
  config: Pick<AppConfigService, 'ollamaUrl' | 'openaiBaseUrl'>,
): string {
  if (provider === 'ollama') return `${config.ollamaUrl}/v1`;
  if (provider === 'openai') return config.openaiBaseUrl;
  return FIXED_BASE_URLS[provider];
}
