import { Controller, Get, Inject } from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { MEMORY_REPOSITORY } from '../repositories/ports/tokens';
import type { MemoryRepository } from '../repositories/ports/memory.repository';
import { retentionRate, type MemoryFunnel } from './memory.types';

export interface MemoryStats {
  /** Without this, a funnel of zeros could mean "nothing worth keeping" or "feature off". */
  enabled: boolean;
  funnel: MemoryFunnel;
  /** `stored / proposed`; null (not 0) before anything has been proposed. */
  retentionRate: number | null;
  /** Facts alive right now — lower than `funnel.stored` once decay has run. */
  factCount: number;
}

// Serves counters only, never the facts: on a public instance they describe its visitors.
@Controller('memory')
export class MemoryController {
  constructor(
    private readonly config: AppConfigService,
    @Inject(MEMORY_REPOSITORY) private readonly facts: MemoryRepository,
  ) {}

  @Get('stats')
  async stats(): Promise<MemoryStats> {
    const funnel = await this.facts.funnel();
    return {
      enabled: this.config.longTermMemory,
      funnel,
      retentionRate: retentionRate(funnel),
      factCount: await this.facts.countFacts(),
    };
  }
}
