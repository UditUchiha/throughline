import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { AskThrottlerGuard, ASK_THROTTLER } from '../agent/ask-throttler.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RetrievalService } from './retrieval.service';
import { RetrievedChunk } from './retrieved-chunk.type';
import { searchQuerySchema, type SearchQuery } from './search-query.dto';

@Controller('knowledge')
export class RagController {
  constructor(private readonly retrievalService: RetrievalService) {}

  // Rate limited per IP: every search spends an embedding call from the agent's quota.
  @UseGuards(AskThrottlerGuard)
  @SkipThrottle({ [ASK_THROTTLER]: true })
  @Get('search')
  async search(
    @Query(new ZodValidationPipe(searchQuerySchema)) query: SearchQuery,
  ): Promise<{ query: string; results: RetrievedChunk[] }> {
    const results = await this.retrievalService.search(query.q, query.k);
    return { query: query.q, results };
  }
}
