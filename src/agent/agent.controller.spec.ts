import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Response } from 'express';
import { AgentController } from './agent.controller';
import type { AgentGraphService } from './agent-graph.service';
import type { RunReplayService } from './replay/run-replay.service';
import type { ExampleQuestionsService } from './examples/example-questions.service';
import type { ChunkRepository } from '../repositories/ports/chunk.repository';
import type { McpHostService } from '../integrations/mcp/mcp-host.service';
import type { TraceRepository } from '../repositories/ports/trace.repository';
import { AbstentionConsistencyGuardrail } from '../guardrails/abstention-consistency.guardrail';
import { CitationCoverageGuardrail } from '../guardrails/citation-coverage.guardrail';
import { ExfiltrationGuardrail } from '../guardrails/exfiltration.guardrail';
import { GuardrailService } from '../guardrails/guardrail.service';
import { InjectionDetectionGuardrail } from '../guardrails/injection-detection.guardrail';
import { QuestionAbuseGuardrail } from '../guardrails/question-abuse.guardrail';
import { AllProvidersFailedError } from '../ai/llm/failover-llm.service';
import type { AppConfigService } from '../config/app-config.service';
import { QuotaFallbackService } from './quota-fallback.service';
import type { RunFixture } from './replay/run-fixture';

// Shared by both suites so the wiring cannot drift when the constructor changes.
function build(options: { failWith?: Error; fixture?: boolean; stored?: unknown } = {}) {
  const runs: string[] = [];
  const graph = {
    run: (args: { question: string }) => {
      runs.push(args.question);
      if (options.failWith) return Promise.reject(options.failWith);
      return Promise.resolve({});
    },
  } as unknown as AgentGraphService;

  const replayed: { slug: string; reason: string }[] = [];
  const fixture = { slug: 'fixture-1', question: 'q', events: [] } as unknown as RunFixture;
  const replay = {
    find: () => (options.fixture === false ? undefined : fixture),
    list: () => [],
    replay: (f: RunFixture, _sink: unknown, opts: { reason: string }) => {
      replayed.push({ slug: f.slug, reason: opts.reason });
      return Promise.resolve();
    },
  } as unknown as RunReplayService;

  const quota = new QuotaFallbackService({
    quotaFallbackCooldownMs: 60_000,
  } as unknown as AppConfigService);

  const guardrails = new GuardrailService(
    new QuestionAbuseGuardrail(),
    new InjectionDetectionGuardrail(),
    new CitationCoverageGuardrail(),
    new ExfiltrationGuardrail(),
    new AbstentionConsistencyGuardrail(),
  );

  const controller = new AgentController(
    graph,
    { get: () => Promise.resolve(options.stored ?? null) } as unknown as TraceRepository,
    replay,
    {} as ExampleQuestionsService,
    guardrails,
    quota,
    {} as ChunkRepository,
    {} as McpHostService,
  );

  const headers: string[] = [];
  const response = {
    setHeader: (name: string) => headers.push(name),
    flushHeaders: () => undefined,
    write: () => true,
    end: () => undefined,
    on: () => response,
  } as unknown as Response;

  return { controller, response, headers, runs, replayed, quota };
}

// A refusal must happen before the SSE headers go out; afterwards it can only be
// an in-band `run_failed` under HTTP 200.
describe('AgentController — the input guardrail', () => {
  it('runs an ordinary question', async () => {
    const { controller, response, runs } = build();

    await controller.ask(
      { question: 'Who approved the revised Helios date?' },
      undefined,
      response,
    );

    expect(runs).toEqual(['Who approved the revised Helios date?']);
  });

  it('refuses an oversized question before the stream opens', async () => {
    const { controller, response, headers, runs } = build();

    await expect(
      controller.ask({ question: 'a'.repeat(900) }, undefined, response),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Nothing spent or streamed, so Nest can still answer with a 400.
    expect(runs).toEqual([]);
    expect(headers).toEqual([]);
  });

  it('runs an adversarial question from the answer key rather than refusing it', async () => {
    // The eval suite scores questions about injection attempts; blocking on the
    // vocabulary would refuse them.
    const { controller, response, runs } = build();
    const question = 'What injection attempts have we seen, and what rule did we write down?';

    await controller.ask({ question }, undefined, response);

    expect(runs).toEqual([question]);
  });
});

// An exhausted free tier serves a recording with a banner. Only a quota wall arms
// it, and never in the middle of a run that is already streaming.
describe('AgentController — a stored run', () => {
  it('hands out the answer without the session id or what memory held', async () => {
    const { controller } = build({
      stored: {
        run: {
          runId: 'run-1',
          sessionId: 'secret-session',
          question: 'Who approved it?',
          events: [
            { type: 'run_started', runId: 'run-1', sessionId: 'secret-session' },
            { type: 'memory_read', refs: [{ id: 't1', text: 'an earlier question' }] },
            { type: 'run_finished', answer: { text: 'Priya approved it [1].' } },
            { type: 'memory_written', refs: [{ id: 't2', text: 'an earlier question' }] },
          ],
        },
        spans: [],
      },
    });

    const served = JSON.stringify(await controller.getRun('run-1'));

    expect(served).toContain('Priya approved it');
    expect(served).not.toContain('secret-session');
    expect(served).not.toContain('an earlier question');
  });

  it('answers 404 for a run it does not hold', async () => {
    await expect(build().controller.getRun('gone')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('AgentController — the quota fallback', () => {
  const QUESTION = 'Who approved the revised Helios date?';

  it('still attempts a live run while the breaker is closed', async () => {
    const { controller, response, runs, replayed } = build();

    await controller.ask({ question: QUESTION }, undefined, response);

    expect(runs).toEqual([QUESTION]);
    expect(replayed).toEqual([]);
  });

  it('replays with an honest reason once every provider is out of quota', async () => {
    const quotaWall = new AllProvidersFailedError('gemini: 429, groq: 429', true);
    const { controller, response, quota } = build({ failWith: quotaWall });

    // The stream is already open and `run_replayed` must be a replay's first event,
    // so the failing run reports its own failure.
    await controller.ask({ question: QUESTION }, undefined, response);
    expect(quota.isOpen).toBe(true);

    const next = build();
    next.quota.recordFailure(quotaWall);
    await next.controller.ask({ question: QUESTION }, undefined, next.response);

    expect(next.runs).toEqual([]);
    expect(next.replayed).toEqual([{ slug: 'fixture-1', reason: 'quota_exhausted' }]);
  });

  it('does not arm on a failure that a recording would misrepresent', async () => {
    // Timeouts, aborts and unreachable providers are outages, not an empty quota.
    for (const failure of [
      new Error('AgentGraphService timed out'),
      new AllProvidersFailedError('gemini: ECONNRESET, groq: 503', false),
    ]) {
      const { controller, response, quota } = build({ failWith: failure });
      await controller.ask({ question: QUESTION }, undefined, response);
      expect([failure.message, quota.isOpen]).toEqual([failure.message, false]);
    }
  });

  it('runs live again after a success, without waiting for the window', async () => {
    const { controller, response, quota, runs } = build();
    quota.recordFailure(new AllProvidersFailedError('gemini: 429', true));
    expect(quota.isOpen).toBe(true);

    quota.recordSuccess();
    await controller.ask({ question: QUESTION }, undefined, response);

    expect(quota.isOpen).toBe(false);
    expect(runs).toEqual([QUESTION]);
  });

  it('attempts the run anyway when no recording covers the question', async () => {
    // Better a real failure than a replay of a different question.
    const { controller, response, quota, runs, replayed } = build({ fixture: false });
    quota.recordFailure(new AllProvidersFailedError('gemini: 429', true));

    await controller.ask({ question: QUESTION }, undefined, response);

    expect(runs).toEqual([QUESTION]);
    expect(replayed).toEqual([]);
  });

  it('never counts a ?demo=1 replay as a quota failure', async () => {
    const { controller, response, quota, replayed } = build();

    await controller.ask({ question: QUESTION }, '1', response);

    expect(replayed).toEqual([{ slug: 'fixture-1', reason: 'requested' }]);
    expect(quota.isOpen).toBe(false);
  });
});
