import { Injectable, Logger } from '@nestjs/common';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { AppConfigService } from '../../config/app-config.service';
import type { AgentEvent, AgentEventSink } from '../events';
import {
  eventDelaysMs,
  fixtureDurationMs,
  isRunFixture,
  normaliseQuestion,
  type RunFixture,
  type RunFixtureSummary,
} from './run-fixture';

/** A captured run that paused this long did so waiting on a provider, not for effect. */
const MAX_GAP_MS = 2_000;

/**
 * Serves recorded runs: the fallback when every provider is out of quota, and a
 * way to build the UI without spending model calls.
 *
 * Fixtures are re-read when the directory changes, because `nest start --watch`
 * watches `src/`, not `fixtures/`, and a fresh `pnpm capture:runs` restarts nothing.
 */
@Injectable()
export class RunReplayService {
  private readonly logger = new Logger(RunReplayService.name);
  private readonly bySlug = new Map<string, RunFixture>();
  private readonly byQuestion = new Map<string, RunFixture>();

  /** Newest fixture mtime as loaded. */
  private loadedStamp = -1;

  constructor(private readonly config: AppConfigService) {
    this.load(this.config.demoRunsPath);
  }

  /** Cheap enough per lookup: a handful of small files, and not a hot path. */
  private refresh(): void {
    const dir = this.config.demoRunsPath;
    if (!existsSync(dir)) return;

    const stamp = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .reduce((newest, f) => Math.max(newest, statSync(join(dir, f)).mtimeMs), 0);

    if (stamp !== this.loadedStamp) {
      this.bySlug.clear();
      this.byQuestion.clear();
      this.load(dir);
    }
  }

  private load(dir: string): void {
    this.loadedStamp = -1;

    if (!existsSync(dir)) {
      this.logger.warn(`No recorded runs at "${dir}" — POST /agent/ask?demo=1 will 404`);
      return;
    }

    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      const path = join(dir, file);
      try {
        const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
        if (!isRunFixture(parsed)) {
          this.logger.warn(`Skipping "${file}": not a recorded run`);
          continue;
        }
        const fixture: RunFixture = { ...parsed, slug: basename(file, '.json') };
        this.bySlug.set(fixture.slug, fixture);
        this.byQuestion.set(normaliseQuestion(fixture.question), fixture);
      } catch (error) {
        this.logger.warn(`Skipping "${file}": ${error instanceof Error ? error.message : error}`);
      }
    }

    this.loadedStamp = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .reduce((newest, f) => Math.max(newest, statSync(join(dir, f)).mtimeMs), 0);

    this.logger.log(`Loaded ${this.bySlug.size} recorded run(s) from ${dir}`);
  }

  list(): RunFixtureSummary[] {
    this.refresh();
    return [...this.bySlug.values()].map((fixture) => ({
      slug: fixture.slug,
      question: fixture.question,
      label: fixture.label,
      capturedAt: fixture.capturedAt,
      durationMs: fixtureDurationMs(fixture.events),
      eventCount: fixture.events.length,
    }));
  }

  find(questionOrSlug: string): RunFixture | undefined {
    this.refresh();
    return (
      this.bySlug.get(questionOrSlug) ?? this.byQuestion.get(normaliseQuestion(questionOrSlug))
    );
  }

  get size(): number {
    this.refresh();
    return this.bySlug.size;
  }

  /**
   * Streams a fixture at its original spacing. `seq` and `ts` are re-stamped so
   * elapsed time reflects the replay; the capture time travels in the leading
   * `run_replayed` event, which marks the stream as a recording.
   */
  async replay(
    fixture: RunFixture,
    sink: AgentEventSink,
    options: { reason: 'requested' | 'quota_exhausted'; signal?: AbortSignal } = {
      reason: 'requested',
    },
  ): Promise<void> {
    let seq = 0;
    // Not `Omit<EmittedAgentEvent, …>`: Omit does not distribute over a union.
    const emit = (event: AgentEvent): void => {
      sink({ ...event, seq: seq++, ts: new Date().toISOString() });
    };

    emit({
      type: 'run_replayed',
      slug: fixture.slug,
      question: fixture.question,
      capturedAt: fixture.capturedAt,
      reason: options.reason,
    });

    const delays = eventDelaysMs(fixture.events, MAX_GAP_MS);

    for (const [index, event] of fixture.events.entries()) {
      if (options.signal?.aborted) return;
      if (delays[index] > 0) await sleep(delays[index], options.signal);
      if (options.signal?.aborted) return;
      if (event.type === 'run_started') {
        // A recording must never move a visitor into the captured conversation.
        emit({ type: 'run_started', runId: event.runId, question: event.question });
      } else {
        emit(event);
      }
    }
  }
}

/** Resolves early on abort so a closed tab does not hold the timer. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort(): void {
      clearTimeout(timer);
      resolve();
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
