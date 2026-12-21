import { Logger } from '@nestjs/common';
import OpenAI, { APIError } from 'openai';
import type { AppConfigService, LlmProvider } from '../../config/app-config.service';
import { resolveBaseUrl, resolveModel } from './model-tiers';
import type { ChatMessage, ChatOptions, ChatResult, ChatTier, LlmService } from './llm.types';
import type { LangSmithTracing } from '../../observability/langsmith-tracing.service';
import type { UsageService } from '../../observability/usage.service';

// Typed so the failover chain can tell "out of budget, try the next" from a bad request.
export class QuotaExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuotaExceededError';
  }
}

/**
 * One OpenAI-compatible client for one provider and key. Not `@Injectable()`: the
 * failover chain needs several, so the factory in `llm.module.ts` builds them.
 */
export class OpenAICompatibleProvider implements LlmService {
  private readonly logger = new Logger(OpenAICompatibleProvider.name);
  private readonly client: OpenAI;

  constructor(
    private readonly config: AppConfigService,
    readonly provider: LlmProvider,
    apiKey: string,
    // LLM_MODEL_* name models on the primary provider only; a fallback would 404 on them.
    private readonly useModelOverrides: boolean,
    private readonly usage: UsageService,
    tracing: LangSmithTracing,
    // Log name for this hop ("gemini#2"); `provider` stays the enum because pricing keys on it.
    readonly label: string = provider,
  ) {
    const baseURL = resolveBaseUrl(provider, this.config.ollamaUrl);

    const client = new OpenAI({
      baseURL,
      apiKey,
      maxRetries: this.config.llmMaxRetries,
      timeout: this.config.llmTimeoutMs,
    });

    // LangGraph's tracing cannot see the raw SDK; without this wrapper a LangSmith trace
    // has no model-call level. A no-op when tracing is off.
    this.client = tracing.wrapClient(client);
    this.logger.log(`LLM provider: ${provider} (${baseURL})`);
  }

  async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<ChatResult> {
    const tier = options.tier ?? 'default';
    const model = resolveModel(
      this.provider,
      tier,
      this.useModelOverrides
        ? {
            fast: this.config.llmModelFast,
            default: this.config.llmModelDefault,
            deep: this.config.llmModelDeep,
          }
        : {},
    );

    const openaiMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];

    if (options.system) {
      openaiMessages.push({ role: 'system', content: options.system });
    }

    for (const msg of messages) {
      openaiMessages.push({ role: msg.role, content: msg.content });
    }

    const start = Date.now();

    const params: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
      model,
      messages: openaiMessages,
      temperature: options.temperature ?? 0,
      max_tokens: options.maxTokens,
    };

    if (options.jsonSchema) {
      params.response_format = {
        type: 'json_schema',
        json_schema: {
          name: 'response',
          schema: options.jsonSchema,
          strict: true,
        },
      };
    }

    let response: OpenAI.Chat.Completions.ChatCompletion;
    try {
      response = await this.client.chat.completions.create(params, {
        signal: options.signal,
        ...requestTimeout(options),
      });
    } catch (error) {
      // Some providers 400 when the *generation* misses the schema (Groq gpt-oss: "Generated
      // JSON does not match the expected schema"). Retry once without response_format and
      // let parseJsonObject validate; every prompt also asks for JSON in words.
      if (options.jsonSchema && error instanceof APIError && error.status === 400) {
        response = await this.retryWithoutStructuredOutput(
          params,
          options,
          model,
          tier,
          error.message,
        );
      } else {
        throw this.describeFailure(error, model, tier);
      }
    }

    const latencyMs = Date.now() - start;
    const choice = response.choices[0];
    const text = choice?.message?.content ?? '';
    const usage = response.usage;

    this.logger.debug(`[${tier}] ${model} — ${usage?.total_tokens ?? '?'} tokens, ${latencyMs}ms`);

    // What was billed: providers resolve aliases to dated builds.
    const servedModel = response.model ?? model;
    const tokens = {
      inputTokens: usage?.prompt_tokens ?? 0,
      outputTokens: usage?.completion_tokens ?? 0,
    };

    return {
      text,
      provider: this.provider,
      model: servedModel,
      usage: tokens,
      latencyMs,
      // Priced per call because failover can switch vendor mid-run. `null` when unpriced.
      costUsd: this.usage.costOf(this.provider, servedModel, tokens),
    };
  }

  private async retryWithoutStructuredOutput(
    params: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
    options: ChatOptions,
    model: string,
    tier: ChatTier,
    causeMessage: string,
  ): Promise<OpenAI.Chat.Completions.ChatCompletion> {
    this.logger.warn(
      `${this.provider} rejected structured output for ${model}: ${causeMessage.slice(0, 100)} — ` +
        `retrying without response_format`,
    );

    const withoutSchema = { ...params };
    delete withoutSchema.response_format;

    try {
      return await this.client.chat.completions.create(withoutSchema, {
        signal: options.signal,
        ...requestTimeout(options),
      });
    } catch (retryError) {
      throw this.describeFailure(retryError, model, tier);
    }
  }

  // The SDK's bare "429 status code (no body)" names neither the provider nor the model.
  private describeFailure(error: unknown, model: string, tier: ChatTier): Error {
    if (error instanceof APIError && error.status === 429) {
      return new QuotaExceededError(
        `${this.provider} rate limit reached for ${model} (tier "${tier}"). Free tiers cap ` +
          `requests per window and one agent run makes several calls — wait for the window to ` +
          `reset, or configure LLM_FALLBACK_PROVIDERS so the run continues on another provider.`,
      );
    }
    if (error instanceof APIError && error.status === 404) {
      return new Error(
        `${this.provider} has no model "${model}" (tier "${tier}"). Model ids are ` +
          `retired over time — check the provider's model list and update src/ai/llm/model-tiers.ts.`,
      );
    }
    return error instanceof Error ? error : new Error(String(error));
  }
}

// The SDK rejects a `timeout` key whose value is undefined, so omit it unless overridden.
function requestTimeout(options: ChatOptions): { timeout?: number } {
  return options.timeoutMs === undefined ? {} : { timeout: options.timeoutMs };
}
