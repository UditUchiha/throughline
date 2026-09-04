import { Injectable } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { Request } from 'express';
import { AppConfigService } from '../config/app-config.service';

// Shared with `AgentController`: the controller and the limiter must agree on what
// a free replay is, or a fixture spends a visitor's budget.
export function isDemoReplay(demo: string | undefined): boolean {
  return demo === '1' || demo === 'true';
}

/**
 * Behind Render, Cloudflare adds a proxy hop `TRUST_PROXY_HOPS` cannot account for,
 * so `request.ip` alone is not a stable per-visitor identity. `CF-Connecting-IP` is
 * overwritten at Cloudflare's edge and cannot be forged; hosts without Cloudflare
 * never send it and fall through to `request.ip`.
 */
export function resolveTracker(request: Pick<Request, 'ip' | 'headers'>): string {
  const cfConnectingIp = request.headers['cf-connecting-ip'];
  if (typeof cfConnectingIp === 'string' && cfConnectingIp.length > 0) return cfConnectingIp;

  // `req.ip` is undefined only once the socket is gone, so that request will not run.
  return request.ip ?? 'unknown';
}

/** Named throttlers; each route skips the other's with `@SkipThrottle`. */
export const ASK_THROTTLER = 'ask';
export const SEARCH_THROTTLER = 'search';

// Separate buckets: a search costs one embedding call and a question ~4 chat calls,
// so a shared count would either starve asks or under-meter search.
export function throttlerOptions(config: AppConfigService): ThrottlerModuleOptions {
  return {
    throttlers: [
      {
        name: ASK_THROTTLER,
        ttl: config.rateLimitWindowMs,
        limit: config.rateLimitMaxAsks,
        // `?demo=1&demo=2` arrives as an array; only a plain string is a replay request.
        skipIf: (context: ExecutionContext) => {
          const { demo } = context.switchToHttp().getRequest<Request>().query;
          return isDemoReplay(typeof demo === 'string' ? demo : undefined);
        },
      },
      {
        name: SEARCH_THROTTLER,
        ttl: config.rateLimitWindowMs,
        limit: config.rateLimitMaxSearches,
      },
    ],
  };
}

/**
 * Rate limit for `POST /agent/ask` and `GET /knowledge/search`; each route skips
 * the other's throttler with `@SkipThrottle`. Replays are not counted, because
 * `?demo=1` makes no model calls and is where a visitor lands once quota is gone.
 *
 * The `request.ip` fallback is only per-visitor because `main.ts` sets Express's
 * `trust proxy` from `TRUST_PROXY_HOPS`; unset behind a proxy, everyone shares one bucket.
 */
@Injectable()
export class AskThrottlerGuard extends ThrottlerGuard {
  // Both option types are interfaces (emitted as `Object`), so a subclass that
  // redeclares the constructor must supply the injection tokens itself.
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly config: AppConfigService,
  ) {
    super(options, storageService, reflector);
  }

  // The demo exemption lives on the `ask` throttler's `skipIf`; here it would also
  // switch off the search limit.
  protected shouldSkip(): Promise<boolean> {
    return Promise.resolve(!this.config.rateLimitEnabled);
  }

  protected getTracker(request: Request): Promise<string> {
    return Promise.resolve(resolveTracker(request));
  }
}
