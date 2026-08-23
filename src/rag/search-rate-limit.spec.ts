import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { throttlerOptions } from '../agent/ask-throttler.guard';
import { AppConfigService } from '../config/app-config.service';
import { RagController } from './rag.controller';
import { RetrievalService } from './retrieval.service';

// Real HTTP: the failure modes are in the wiring (missing guard, demo exemption leaking, shared bucket).
describe('GET /knowledge/search — per-IP rate limit', () => {
  let app: INestApplication<App>;

  async function boot(rateLimitEnabled = true) {
    // Ask limit below search's, so search counted against `ask` would fail the second request.
    const config = {
      rateLimitEnabled,
      rateLimitWindowMs: 60_000,
      rateLimitMaxAsks: 1,
      rateLimitMaxSearches: 2,
    } as AppConfigService;
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot(throttlerOptions(config))],
      controllers: [RagController],
      providers: [
        { provide: AppConfigService, useValue: config },
        { provide: RetrievalService, useValue: { search: () => Promise.resolve([]) } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  }

  afterEach(() => app.close());

  const search = (ip: string, query = '') =>
    request(app.getHttpServer())
      .get(`/knowledge/search?q=budget${query}`)
      .set('CF-Connecting-IP', ip);

  it('allows the configured number of searches, then answers 429', async () => {
    await boot();
    await search('203.0.113.1').expect(200);
    await search('203.0.113.1').expect(200);
    await search('203.0.113.1').expect(429);
  });

  it('counts each client separately', async () => {
    await boot();
    await search('203.0.113.1').expect(200);
    await search('203.0.113.1').expect(200);
    await search('203.0.113.1').expect(429);
    await search('198.51.100.7').expect(200);
  });

  it('does not let ?demo=1 bypass it — that exemption is for replayed asks only', async () => {
    await boot();
    await search('203.0.113.1', '&demo=1').expect(200);
    await search('203.0.113.1', '&demo=1').expect(200);
    await search('203.0.113.1', '&demo=1').expect(429);
  });

  it('is off when RATE_LIMIT_ENABLED=false', async () => {
    await boot(false);
    for (let i = 0; i < 4; i++) await search('203.0.113.1').expect(200);
  });
});
