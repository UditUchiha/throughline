import { Injectable, Logger } from '@nestjs/common';
import { AllProvidersFailedError } from '../ai/llm/failover-llm.service';
import { AppConfigService } from '../config/app-config.service';

/**
 * Remembers that every provider was out of quota, so the next visitor gets a
 * recording instead of a failure.
 *
 * It diverts the *next* request, not the failing one: `run_replayed` must be a
 * replay's first event, so a run cannot switch to a recording halfway. The
 * window is time-based because probing the quota would itself cost a model call.
 */
@Injectable()
export class QuotaFallbackService {
  private readonly logger = new Logger(QuotaFallbackService.name);

  /** Epoch ms until which live runs are diverted; null when the breaker is closed. */
  private openUntil: number | null = null;

  constructor(private readonly config: AppConfigService) {}

  get isOpen(): boolean {
    if (this.openUntil === null) return false;
    if (Date.now() < this.openUntil) return true;

    this.openUntil = null;
    this.logger.log('Quota cooldown expired — serving live runs again');
    return false;
  }

  recordSuccess(): void {
    if (this.openUntil === null) return;
    this.openUntil = null;
    this.logger.log('A live run succeeded — quota fallback disarmed');
  }

  /**
   * Arms only when the whole chain refused on quota. A timeout or an unreachable
   * provider is an outage, and replaying a fixture for it would hide one.
   */
  recordFailure(error: unknown): void {
    if (!(error instanceof AllProvidersFailedError) || !error.quotaOnly) return;

    this.openUntil = Date.now() + this.config.quotaFallbackCooldownMs;
    this.logger.warn(
      `Every provider is out of quota — replaying recorded runs for the next ` +
        `${Math.round(this.config.quotaFallbackCooldownMs / 1000)}s`,
    );
  }
}
