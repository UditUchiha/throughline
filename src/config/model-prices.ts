import type { LlmProvider } from './app-config.service';

// USD per 1M tokens. Input and output are split because output costs 4-6x input and this
// agent is input-heavy, so a blended rate would misstate cost.
export interface ModelPrice {
  inputPerMillion: number;
  outputPerMillion: number;
}

/**
 * Standard synchronous list prices, keyed by the `provider/model` string in
 * `run_finished.models`. Prices go stale without failing, so re-check them against the
 * linked pages. An absent model is priced `null`, never zero: an understated cost looks
 * like an answer.
 */
const MODEL_PRICES: Record<string, ModelPrice> = {
  // https://ai.google.dev/gemini-api/docs/pricing
  'gemini/gemini-3.5-flash-lite': { inputPerMillion: 0.3, outputPerMillion: 2.5 },
  'gemini/gemini-3.5-flash': { inputPerMillion: 1.5, outputPerMillion: 9.0 },

  // Groq model ids contain a slash; keys are matched whole, never parsed.
  // https://console.groq.com/docs/model/openai/gpt-oss-120b
  'groq/openai/gpt-oss-20b': { inputPerMillion: 0.075, outputPerMillion: 0.3 },
  'groq/openai/gpt-oss-120b': { inputPerMillion: 0.15, outputPerMillion: 0.6 },

  // https://openrouter.ai/meta-llama/llama-3.3-70b-instruct
  'openrouter/meta-llama/llama-3.3-70b-instruct': {
    inputPerMillion: 0.1,
    outputPerMillion: 0.32,
  },
  // `:free` endpoints really cost $0, so they are listed rather than left unpriced.
  'openrouter/meta-llama/llama-3.1-8b-instruct:free': {
    inputPerMillion: 0,
    outputPerMillion: 0,
  },
};

/**
 * The served model id may differ from the one requested (Gemini prefixes `models/`,
 * aliases resolve to dated builds like `-flash-002`), so fall back to a prefix match.
 */
export function priceFor(provider: LlmProvider, model: string): ModelPrice | null {
  // Local inference is free, not unpriced.
  if (provider === 'ollama') return { inputPerMillion: 0, outputPerMillion: 0 };

  const key = `${provider}/${normaliseModelId(model)}`;
  const exact = MODEL_PRICES[key];
  if (exact) return exact;

  // Longest key first, so `-flash-lite` never matches the shorter `-flash` prefix.
  const alias = Object.keys(MODEL_PRICES)
    .filter((candidate) => key.startsWith(`${candidate}-`))
    .sort((a, b) => b.length - a.length)[0];

  return alias ? MODEL_PRICES[alias] : null;
}

function normaliseModelId(model: string): string {
  return model
    .trim()
    .toLowerCase()
    .replace(/^models\//, '');
}
