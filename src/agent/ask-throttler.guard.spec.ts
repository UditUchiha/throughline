import type { ExecutionContext } from '@nestjs/common';
import type { ThrottlerOptions } from '@nestjs/throttler';
import type { AppConfigService } from '../config/app-config.service';
import {
  ASK_THROTTLER,
  SEARCH_THROTTLER,
  isDemoReplay,
  resolveTracker,
  throttlerOptions,
} from './ask-throttler.guard';

describe('isDemoReplay', () => {
  it('recognises both spellings a query string can produce', () => {
    expect(isDemoReplay('1')).toBe(true);
    expect(isDemoReplay('true')).toBe(true);
  });

  it('rejects anything else, including undefined and a near-miss', () => {
    expect(isDemoReplay(undefined)).toBe(false);
    expect(isDemoReplay('0')).toBe(false);
    expect(isDemoReplay('True')).toBe(false);
  });
});

describe('resolveTracker', () => {
  function request(headers: Record<string, string | string[]>, ip?: string) {
    return { ip, headers };
  }

  it('prefers CF-Connecting-IP when Cloudflare set it', () => {
    expect(resolveTracker(request({ 'cf-connecting-ip': '203.0.113.9' }, '10.0.0.5'))).toBe(
      '203.0.113.9',
    );
  });

  it('falls back to request.ip when there is no Cloudflare in front', () => {
    expect(resolveTracker(request({}, '203.0.113.9'))).toBe('203.0.113.9');
  });

  it('ignores an empty header rather than bucketing every visitor together', () => {
    expect(resolveTracker(request({ 'cf-connecting-ip': '' }, '203.0.113.9'))).toBe('203.0.113.9');
  });

  it('does not trust an array-shaped header as a single identity', () => {
    // Cloudflare's edge never produces a duplicated header, so this one is client-controlled.
    expect(
      resolveTracker(request({ 'cf-connecting-ip': ['1.2.3.4', '5.6.7.8'] }, '203.0.113.9')),
    ).toBe('203.0.113.9');
  });

  it('falls back to "unknown" when neither is available', () => {
    expect(resolveTracker(request({}))).toBe('unknown');
  });
});

describe('throttlerOptions', () => {
  const config = {
    rateLimitWindowMs: 60_000,
    rateLimitMaxAsks: 5,
    rateLimitMaxSearches: 30,
  } as AppConfigService;
  const { throttlers } = throttlerOptions(config) as { throttlers: ThrottlerOptions[] };
  const named = (name: string) => throttlers.find((t) => t.name === name)!;
  const context = (query: Record<string, unknown>) =>
    ({ switchToHttp: () => ({ getRequest: () => ({ query }) }) }) as unknown as ExecutionContext;

  it('gives ask and search their own limits', () => {
    expect(named(ASK_THROTTLER).limit).toBe(5);
    expect(named(SEARCH_THROTTLER).limit).toBe(30);
  });

  it('exempts replayed asks, and only a plain ?demo=1', () => {
    const skipIf = named(ASK_THROTTLER).skipIf!;
    expect(skipIf(context({ demo: '1' }))).toBe(true);
    expect(skipIf(context({}))).toBe(false);
    expect(skipIf(context({ demo: ['1', '1'] }))).toBe(false);
  });

  it('exempts nothing on search', () => {
    expect(named(SEARCH_THROTTLER).skipIf).toBeUndefined();
  });
});
