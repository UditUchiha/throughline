import type { PersistedRun, RunSpan } from '../../common/types/trace.types';

/** Finished agent runs and their spans, always written and read together. */
export interface TraceRepository {
  save(run: PersistedRun, spans: RunSpan[]): Promise<void>;
  get(runId: string): Promise<{ run: PersistedRun; spans: RunSpan[] } | null>;
}
