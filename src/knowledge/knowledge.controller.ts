import { Controller, Post, UseGuards } from '@nestjs/common';
import { AdminTokenGuard } from './admin-token.guard';
import { IndexingService, ReindexSummary } from './indexing.service';

@Controller('knowledge')
export class KnowledgeController {
  constructor(private readonly indexingService: IndexingService) {}

  // Operator-only: a reindex re-embeds every changed document against the
  // shared embedding quota.
  @UseGuards(AdminTokenGuard)
  @Post('reindex')
  async reindex(): Promise<ReindexSummary> {
    return this.indexingService.reindexAll();
  }
}
