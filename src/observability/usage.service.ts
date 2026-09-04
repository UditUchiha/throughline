import { Injectable, Logger } from '@nestjs/common';
import type { LlmProvider } from '../config/app-config.service';
import { priceFor } from '../config/model-prices';

export interface CallUsage {
  inputTokens: number;
  outputTokens: number;
}

// Injectable only for the warn-once state about unpriced models.
@Injectable()
export class UsageService {
  private readonly logger = new Logger(UsageService.name);
  private readonly reported = new Set<string>();

  // `null`, not 0, for an unpriced model; recordUsage makes the whole run's cost unknown.
  costOf(provider: LlmProvider, model: string, usage: CallUsage): number | null {
    const price = priceFor(provider, model);

    if (!price) {
      const key = `${provider}/${model}`;
      if (!this.reported.has(key)) {
        this.reported.add(key);
        this.logger.warn(
          `No price for "${key}" — runs served by it will report cost as unknown. ` +
            `Add it to src/config/model-prices.ts to price them.`,
        );
      }
      return null;
    }

    return (
      (usage.inputTokens / 1_000_000) * price.inputPerMillion +
      (usage.outputTokens / 1_000_000) * price.outputPerMillion
    );
  }
}
