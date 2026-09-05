import { describe, expect, it } from 'vitest';
import { connectionCause, sourceForTool } from './presentation';
import { sourceName } from './narrate';

/** An unknown source must render under its raw name, not crash or vanish. */
describe('sourceName', () => {
  it('names the three corpus sources', () => {
    expect(sourceName('mail')).toBe('email');
    expect(sourceName('notes')).toBe('notes');
  });

  it('uses an unknown source’s own name', () => {
    expect(sourceName('gmail')).toBe('gmail');
  });
});

describe('sourceForTool', () => {
  it('maps the corpus tools to their source', () => {
    expect(sourceForTool('mail_search')).toBe('mail');
    expect(sourceForTool('notes_search')).toBe('notes');
  });

  // Connector tools are named after their server; the evidence cards still show the real source.
  it('leaves a connector tool neutral instead of guessing', () => {
    expect(sourceForTool('obsidian_search_notes')).toBeNull();
  });
});

/** A rate limit must not be reported as a sleeping instance; `status` is what tells them apart. */
describe('connectionCause', () => {
  it('is local-dev only when a local API sent no response', () => {
    expect(connectionCause(true, null)).toBe('local-dev');
    expect(connectionCause(true, 429)).toBe('rate-limited');
    expect(connectionCause(true, 500)).toBe('api-error');
  });

  it('is rate-limited on a 429 against a deployed API', () => {
    expect(connectionCause(false, 429)).toBe('rate-limited');
  });

  it('is no-response when the request never got one back', () => {
    // DNS failure, refused connection or blocked CORS preflight: no status at all.
    expect(connectionCause(false, null)).toBe('no-response');
  });

  it('is api-error for any other status, rather than guessing a cold start', () => {
    expect(connectionCause(false, 400)).toBe('api-error');
    expect(connectionCause(false, 500)).toBe('api-error');
    expect(connectionCause(false, 404)).toBe('api-error');
  });
});
