import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppConfigService } from '../config/app-config.service';
import { IndexingService } from './indexing.service';
import { KnowledgeController } from './knowledge.controller';

describe('POST /knowledge/reindex — admin token', () => {
  const TOKEN = 'a-sufficiently-long-admin-token';
  let app: INestApplication<App>;
  let reindexCalls: number;

  async function boot(adminToken: string | undefined) {
    reindexCalls = 0;
    const moduleRef = await Test.createTestingModule({
      controllers: [KnowledgeController],
      providers: [
        { provide: AppConfigService, useValue: { adminToken } },
        {
          provide: IndexingService,
          useValue: {
            reindexAll: () => {
              reindexCalls++;
              return Promise.resolve({ indexed: 0, skipped: 172 });
            },
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  }

  afterEach(() => app.close());

  const reindex = () => request(app.getHttpServer()).post('/knowledge/reindex');

  it('runs the reindex for the right bearer token', async () => {
    await boot(TOKEN);
    await reindex().set('Authorization', `Bearer ${TOKEN}`).expect(201);
    expect(reindexCalls).toBe(1);
  });

  it('refuses a request with no token', async () => {
    await boot(TOKEN);
    await reindex().expect(401);
    expect(reindexCalls).toBe(0);
  });

  it('refuses a wrong token, including a prefix of the right one', async () => {
    await boot(TOKEN);
    await reindex().set('Authorization', 'Bearer nope').expect(401);
    await reindex()
      .set('Authorization', `Bearer ${TOKEN.slice(0, -1)}`)
      .expect(401);
    // The token without the scheme is not a bearer credential.
    await reindex().set('Authorization', TOKEN).expect(401);
    expect(reindexCalls).toBe(0);
  });

  it('fails closed when no ADMIN_TOKEN is configured, even for an empty bearer', async () => {
    await boot(undefined);
    await reindex().expect(403);
    await reindex().set('Authorization', 'Bearer ').expect(403);
    expect(reindexCalls).toBe(0);
  });
});
