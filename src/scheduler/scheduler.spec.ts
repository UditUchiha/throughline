import type { SchedulerRegistry } from '@nestjs/schedule';
import type { AppConfigService } from '../config/app-config.service';
import type { IndexingService } from '../knowledge/indexing.service';
import type { LongTermMemoryService } from '../memory/long-term-memory.service';
import { MemoryConsolidationScheduler } from './memory-consolidation.scheduler';
import { ReindexScheduler } from './reindex.scheduler';

// An unhandled rejection inside a `setInterval` callback crashes the process.

function registry(): { registry: SchedulerRegistry; names: string[]; intervals: NodeJS.Timeout[] } {
  const names: string[] = [];
  const intervals: NodeJS.Timeout[] = [];
  return {
    names,
    intervals,
    registry: {
      addInterval: (name: string, interval: NodeJS.Timeout) => {
        names.push(name);
        intervals.push(interval);
      },
    } as unknown as SchedulerRegistry,
  };
}

describe('ReindexScheduler', () => {
  const config = { reindexIntervalMs: 60_000 } as AppConfigService;

  it('registers the interval and reindexes once at boot', async () => {
    const { registry: reg, names, intervals } = registry();
    let calls = 0;
    const indexing = {
      reindexAll: () => {
        calls += 1;
        return Promise.resolve({ indexed: [], skipped: ['a'], removed: [], totalChunks: 0 });
      },
    } as unknown as IndexingService;

    new ReindexScheduler(config, indexing, reg).onModuleInit();
    // `onModuleInit` does not await the boot pass.
    await Promise.resolve();

    expect(names).toEqual(['background-reindex']);
    expect(calls).toBe(1);
    intervals.forEach(clearInterval);
  });

  it('survives a failing boot reindex instead of taking the process down', async () => {
    // The empty-corpus guard throws down this path.
    const { registry: reg, intervals } = registry();
    const indexing = {
      reindexAll: () => Promise.reject(new Error('Refusing to reindex: no documents found')),
    } as unknown as IndexingService;

    const scheduler = new ReindexScheduler(config, indexing, reg);

    expect(() => scheduler.onModuleInit()).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
    intervals.forEach(clearInterval);
  });
});

describe('MemoryConsolidationScheduler', () => {
  const enabled = {
    longTermMemory: true,
    memoryConsolidationIntervalMs: 60_000,
    memoryTtlDays: 30,
  } as AppConfigService;

  it('registers an interval when long-term memory is on', () => {
    const { registry: reg, names, intervals } = registry();
    const memory = { consolidate: () => Promise.resolve() } as unknown as LongTermMemoryService;

    new MemoryConsolidationScheduler(enabled, memory, reg).onModuleInit();

    expect(names).toEqual(['memory-consolidation']);
    intervals.forEach(clearInterval);
  });

  it('registers no interval at all when long-term memory is off', () => {
    const { registry: reg, names } = registry();
    const memory = { consolidate: () => Promise.resolve() } as unknown as LongTermMemoryService;

    new MemoryConsolidationScheduler(
      { ...enabled, longTermMemory: false } as AppConfigService,
      memory,
      reg,
    ).onModuleInit();

    expect(names).toEqual([]);
  });

  it('does not consolidate at boot, unlike the reindexer', () => {
    // Consolidation re-embeds every fact, so a boot run would spend quota on each restart.
    const { registry: reg, intervals } = registry();
    let calls = 0;
    const memory = {
      consolidate: () => {
        calls += 1;
        return Promise.resolve();
      },
    } as unknown as LongTermMemoryService;

    new MemoryConsolidationScheduler(enabled, memory, reg).onModuleInit();

    expect(calls).toBe(0);
    intervals.forEach(clearInterval);
  });
});
