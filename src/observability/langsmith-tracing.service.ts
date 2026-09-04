import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { awaitAllCallbacks } from '@langchain/core/callbacks/promises';
import type OpenAI from 'openai';
import { Client } from 'langsmith';
import { wrapOpenAI } from 'langsmith/wrappers';
import { traceable } from 'langsmith/traceable';
import { AppConfigService } from '../config/app-config.service';

/**
 * LangGraph traces the graph by reading LANGSMITH_* from process.env, so validated
 * values are written back there. Model calls (raw `openai` SDK) and tools (plain
 * functions) are invisible to it; `wrapClient` and `traceTool` add those trace levels.
 */
@Injectable()
export class LangSmithTracing implements OnApplicationShutdown {
  private readonly logger = new Logger(LangSmithTracing.name);
  private readonly enabled: boolean;
  // Our own client so shutdown has a handle to flush.
  private readonly client: Client | null;

  // In the constructor, not onModuleInit: LlmModule's factory calls wrapClient before any
  // lifecycle hook fires.
  constructor(private readonly config: AppConfigService) {
    this.enabled = config.langsmithTracing;

    if (!this.enabled) {
      // Overrides a stray LANGSMITH_TRACING=true inherited from the shell.
      process.env.LANGSMITH_TRACING = 'false';
      this.client = null;
      return;
    }

    process.env.LANGSMITH_TRACING = 'true';
    process.env.LANGSMITH_API_KEY = config.langsmithApiKey;
    process.env.LANGSMITH_PROJECT = config.langsmithProject;
    process.env.LANGSMITH_ENDPOINT = config.langsmithEndpoint;

    this.client = new Client({
      apiKey: config.langsmithApiKey,
      apiUrl: config.langsmithEndpoint,
    });

    this.logger.log(`LangSmith tracing enabled — project "${config.langsmithProject}"`);
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  // Completions become child runs of the executing graph node. Untouched when tracing is off.
  wrapClient(client: OpenAI): OpenAI {
    if (!this.enabled || !this.client) return client;
    return wrapOpenAI(client, { client: this.client });
  }

  // Retrieval calls as child runs of the graph node. Untouched when tracing is off.
  traceTool<TArgs extends unknown[], TResult>(
    name: string,
    run: (...args: TArgs) => Promise<TResult>,
  ): (...args: TArgs) => Promise<TResult> {
    if (!this.enabled || !this.client) return run;

    // TraceableFunction's extra RunTree overload does not unify with `(...args: TArgs)`.
    return traceable(run, { name, run_type: 'retriever', client: this.client }) as unknown as (
      ...args: TArgs
    ) => Promise<TResult>;
  }

  // Traces are batched; flush them or the last run before exit is lost.
  async onApplicationShutdown(): Promise<void> {
    if (!this.enabled || !this.client) return;

    try {
      // LangGraph's callback queue, then the wrapper's own batches.
      await awaitAllCallbacks();
      await this.client.awaitPendingTraceBatches();
    } catch (error) {
      // Losing traces must never turn a clean shutdown into a failed one.
      this.logger.warn(
        `Could not flush pending LangSmith traces: ${error instanceof Error ? error.message : error}`,
      );
    }
  }
}
