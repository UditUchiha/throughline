import { validateEnv } from './env.schema';

const BASE = { LLM_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-key' };

describe('env schema — observability', () => {
  it('defaults tracing off, so a clone needs no extra account', () => {
    expect(validateEnv({ ...BASE }).LANGSMITH_TRACING).toBe(false);
  });

  it('reads "false" as false', () => {
    // z.coerce.boolean() would read the string "false" as true.
    expect(validateEnv({ ...BASE, LANGSMITH_TRACING: 'false' }).LANGSMITH_TRACING).toBe(false);
    expect(validateEnv({ ...BASE, LANGSMITH_TRACING: '0' }).LANGSMITH_TRACING).toBe(false);
  });

  it('reads "true" and "1" as true', () => {
    const on = { ...BASE, LANGSMITH_API_KEY: 'ls-key' };
    expect(validateEnv({ ...on, LANGSMITH_TRACING: 'true' }).LANGSMITH_TRACING).toBe(true);
    expect(validateEnv({ ...on, LANGSMITH_TRACING: '1' }).LANGSMITH_TRACING).toBe(true);
  });

  it('tolerates casing and stray whitespace', () => {
    expect(
      validateEnv({ ...BASE, LANGSMITH_API_KEY: 'k', LANGSMITH_TRACING: ' TRUE ' })
        .LANGSMITH_TRACING,
    ).toBe(true);
  });

  it('refuses a value that is neither true nor false', () => {
    expect(() => validateEnv({ ...BASE, LANGSMITH_TRACING: 'yes-please' })).toThrow();
  });

  it('refuses tracing without an API key', () => {
    // Without a key LangSmith drops traces without any error.
    expect(() => validateEnv({ ...BASE, LANGSMITH_TRACING: 'true' })).toThrow(
      /LANGSMITH_API_KEY is not set/,
    );
  });

  it('accepts tracing with a key, and defaults the project name', () => {
    const config = validateEnv({ ...BASE, LANGSMITH_TRACING: 'true', LANGSMITH_API_KEY: 'ls-key' });

    expect(config.LANGSMITH_TRACING).toBe(true);
    expect(config.LANGSMITH_PROJECT).toBe('throughline');
    expect(config.LANGSMITH_ENDPOINT).toBe('https://api.smith.langchain.com');
  });

  it('does not require a key when tracing is off', () => {
    expect(() => validateEnv({ ...BASE, LANGSMITH_TRACING: 'false' })).not.toThrow();
  });
});

describe('env schema — ADMIN_TOKEN', () => {
  it('treats unset and blank alike, as "reindex disabled"', () => {
    // .env.example ships it blank.
    expect(validateEnv({ ...BASE }).ADMIN_TOKEN).toBeUndefined();
    expect(validateEnv({ ...BASE, ADMIN_TOKEN: '' }).ADMIN_TOKEN).toBeUndefined();
    expect(validateEnv({ ...BASE, ADMIN_TOKEN: '   ' }).ADMIN_TOKEN).toBeUndefined();
  });

  it('refuses a token too short to be one', () => {
    expect(() => validateEnv({ ...BASE, ADMIN_TOKEN: 'admin' })).toThrow(/ADMIN_TOKEN/);
  });

  it('keeps a real token, trimmed', () => {
    expect(validateEnv({ ...BASE, ADMIN_TOKEN: ' 0123456789abcdef ' }).ADMIN_TOKEN).toBe(
      '0123456789abcdef',
    );
  });
});
