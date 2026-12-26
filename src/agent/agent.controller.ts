import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Logger,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { GuardrailService } from '../guardrails/guardrail.service';
import { AgentGraphService } from './agent-graph.service';
import { AskThrottlerGuard, SEARCH_THROTTLER, isDemoReplay } from './ask-throttler.guard';
import { QuotaFallbackService } from './quota-fallback.service';
import { type ConnectorSummary, McpHostService } from '../integrations/mcp/mcp-host.service';
import type { ChunkRepository, SourceCount } from '../repositories/ports/chunk.repository';
import { CHUNK_REPOSITORY, TRACE_REPOSITORY } from '../repositories/ports/tokens';
import type { TraceRepository } from '../repositories/ports/trace.repository';
import type { PersistedRun, RunSpan } from '../common/types/trace.types';
import { askRequestSchema, type AskRequest } from './dto/ask.dto';
import type { EmittedAgentEvent } from './events';
import { RunReplayService } from './replay/run-replay.service';
import { normaliseQuestion, type RunFixtureSummary } from './replay/run-fixture';
import { ExampleQuestionsService } from './examples/example-questions.service';
import type { ExampleQuestion } from './examples/example-question';

type SharedRun = Omit<PersistedRun, 'sessionId'>;

/**
 * A run's link may be passed on. It shows that answer, but not the session id, which would let
 * the reader continue the conversation, nor what memory held from other questions.
 */
function toSharedRun(stored: PersistedRun): SharedRun {
  const run: SharedRun & { sessionId?: string } = {
    ...stored,
    events: stored.events
      .filter((event) => event.type !== 'memory_read' && event.type !== 'memory_written')
      .map((event) => (event.type === 'run_started' ? { ...event, sessionId: undefined } : event)),
  };
  delete run.sessionId;
  return run;
}

@Controller('agent')
export class AgentController {
  private readonly logger = new Logger(AgentController.name);

  constructor(
    private readonly graph: AgentGraphService,
    @Inject(TRACE_REPOSITORY) private readonly traces: TraceRepository,
    private readonly replay: RunReplayService,
    private readonly examples: ExampleQuestionsService,
    private readonly guardrails: GuardrailService,
    private readonly quota: QuotaFallbackService,
    @Inject(CHUNK_REPOSITORY) private readonly chunks: ChunkRepository,
    private readonly mcp: McpHostService,
  ) {}

  /**
   * Streams the run as SSE. `@Res()` because `@Sse()` only registers GET routes and
   * the question belongs in a body. `?demo=1` replays a recorded run over the same
   * route and event stream, so the demo exercises the real client path.
   */
  // Throttled here, not on the controller: the GETs are free and the example list
  // must load for someone who has not asked anything yet.
  @UseGuards(AskThrottlerGuard)
  @SkipThrottle({ [SEARCH_THROTTLER]: true })
  @Post('ask')
  async ask(
    @Body(new ZodValidationPipe(askRequestSchema)) body: AskRequest,
    @Query('demo') demo: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    // Before the stream opens: once headers are sent a refusal can only be an
    // in-band `run_failed` under HTTP 200.
    const inputVerdicts = await this.guardrails.checkQuestion({ question: body.question });
    this.guardrails.report('pre-run', inputVerdicts);
    const blocking = this.guardrails.blocked(inputVerdicts);
    if (blocking) {
      throw new BadRequestException(blocking.detail);
    }

    const write = this.openEventStream(response);

    // Stop spending model calls when the visitor leaves. Listen on the response:
    // since Node 16 the request emits `close` as soon as its body has been read.
    const controller = new AbortController();
    response.on('close', () => controller.abort());

    try {
      if (isDemoReplay(demo)) {
        await this.streamRecorded(body.question, write, 'requested', controller.signal);
        return;
      }

      // Decided before the run, so `run_replayed` stays the first event the client sees.
      if (this.quota.isOpen && this.replay.find(body.question)) {
        await this.streamRecorded(body.question, write, 'quota_exhausted', controller.signal);
        return;
      }

      // The run records its own trace, failures included.
      await this.graph.run({
        question: body.question,
        sessionId: body.sessionId,
        sink: write,
        signal: controller.signal,
      });
      this.quota.recordSuccess();
    } catch (error) {
      this.quota.recordFailure(error);
      // The graph has already emitted `run_failed` to the client.
      this.logger.error(`Agent run failed: ${error instanceof Error ? error.message : error}`);
    } finally {
      response.end();
    }
  }

  // Also the source of the UI's examples that are known to produce a good answer.
  @Get('demo')
  listDemoRuns(): { runs: RunFixtureSummary[] } {
    return { runs: this.replay.list() };
  }

  // `demoSlug` marks the examples that still work once the API's quota is spent.
  @Get('examples')
  listExamples(): { questions: ExampleQuestion[] } {
    // One pass: `replay.find()` re-stats the fixture directory on every call.
    const slugByQuestion = new Map(
      this.replay.list().map((run) => [normaliseQuestion(run.question), run.slug]),
    );

    const questions = this.examples.list().map((question) => {
      const slug = slugByQuestion.get(normaliseQuestion(question.question));
      return slug ? { ...question, demoSlug: slug } : question;
    });
    return { questions };
  }

  /** What a question can be answered from: the indexed corpus plus connected MCP servers. */
  @Get('sources')
  async listSources(): Promise<{ sources: SourceCount[]; connectors: ConnectorSummary[] }> {
    return {
      sources: await this.chunks.countDocumentsBySource(),
      connectors: this.mcp.connectors(),
    };
  }

  /** One run: its metadata, the event stream it produced, and its span tree. */
  @Get('runs/:runId')
  async getRun(@Param('runId') runId: string): Promise<{ run: SharedRun; spans: RunSpan[] }> {
    const trace = await this.traces.get(runId);
    if (!trace) {
      throw new NotFoundException(`No recorded run "${runId}"`);
    }
    return { run: toSharedRun(trace.run), spans: trace.spans };
  }

  private async streamRecorded(
    question: string,
    write: (event: EmittedAgentEvent) => void,
    reason: 'requested' | 'quota_exhausted',
    signal: AbortSignal,
  ): Promise<void> {
    const fixture = this.replay.find(question);

    if (!fixture) {
      // In-stream rather than a 404: the headers are already sent.
      write({
        type: 'run_failed',
        error:
          `No recorded run for "${question}". Available: ` +
          `${
            this.replay
              .list()
              .map((r) => r.question)
              .join(' | ') || '(none captured yet — run pnpm capture:runs)'
          }`,
        seq: 0,
        ts: new Date().toISOString(),
      });
      return;
    }

    await this.replay.replay(fixture, write, { reason, signal });
  }

  private openEventStream(response: Response): (event: EmittedAgentEvent) => void {
    response.setHeader('Content-Type', 'text/event-stream');
    response.setHeader('Cache-Control', 'no-cache, no-transform');
    response.setHeader('Connection', 'keep-alive');
    // Tells nginx-style proxies not to buffer, which would defeat streaming.
    response.setHeader('X-Accel-Buffering', 'no');
    response.flushHeaders();

    return (event: EmittedAgentEvent): void => {
      // Named events let EventSource consumers subscribe per type; the same
      // payload is repeated in `data` so a generic onmessage handler also works.
      response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    };
  }
}
