import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { AppConfigService } from '../config/app-config.service';
import { IndexingService } from '../knowledge/indexing.service';

@Injectable()
export class ReindexScheduler implements OnModuleInit {
  private readonly logger = new Logger(ReindexScheduler.name);

  constructor(
    private readonly config: AppConfigService,
    private readonly indexingService: IndexingService,
    private readonly schedulerRegistry: SchedulerRegistry,
  ) {}

  onModuleInit(): void {
    const interval = setInterval(() => void this.runReindex(), this.config.reindexIntervalMs);
    this.schedulerRegistry.addInterval('background-reindex', interval);
    this.logger.log(`Background reindex scheduled every ${this.config.reindexIntervalMs}ms`);

    // Also run at boot; cheap when nothing changed (checksums), and failure is only logged.
    void this.runReindex();
  }

  private async runReindex(): Promise<void> {
    try {
      const summary = await this.indexingService.reindexAll();
      this.logger.log(
        `Background reindex: indexed=${summary.indexed.length} skipped=${summary.skipped.length} removed=${summary.removed.length} chunks=${summary.totalChunks}`,
      );
    } catch (err) {
      this.logger.error(
        `Background reindex failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
