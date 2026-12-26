import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { AppConfigService } from '../config/app-config.service';
import { LongTermMemoryService } from '../memory/long-term-memory.service';

/**
 * Periodic memory consolidation. Unlike the reindexer it does not run at boot:
 * it re-embeds every surviving fact, which would spend quota on every restart.
 */
@Injectable()
export class MemoryConsolidationScheduler implements OnModuleInit {
  private readonly logger = new Logger(MemoryConsolidationScheduler.name);

  constructor(
    private readonly config: AppConfigService,
    private readonly memory: LongTermMemoryService,
    private readonly schedulerRegistry: SchedulerRegistry,
  ) {}

  onModuleInit(): void {
    // No interval at all when nothing writes to the store.
    if (!this.config.longTermMemory) {
      this.logger.log('Long-term memory is off (LONG_TERM_MEMORY=false) — consolidation idle');
      return;
    }

    const interval = setInterval(
      () => void this.consolidate(),
      this.config.memoryConsolidationIntervalMs,
    );
    this.schedulerRegistry.addInterval('memory-consolidation', interval);
    this.logger.log(
      `Memory consolidation scheduled every ${this.config.memoryConsolidationIntervalMs}ms ` +
        `(forgetting facts unused for ${this.config.memoryTtlDays} days)`,
    );
  }

  private async consolidate(): Promise<void> {
    try {
      await this.memory.consolidate();
    } catch (error) {
      // Non-fatal: the store is just larger than it should be until the next tick.
      this.logger.error(
        `Memory consolidation failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
