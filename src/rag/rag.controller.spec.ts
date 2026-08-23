import { BadRequestException } from '@nestjs/common';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RagController } from './rag.controller';
import type { RetrievalService } from './retrieval.service';
import { searchQuerySchema, type SearchQuery } from './search-query.dto';

describe('GET /knowledge/search — query validation', () => {
  const pipe = new ZodValidationPipe(searchQuerySchema);
  const parse = (query: unknown): SearchQuery => pipe.transform(query);

  it('accepts a plain question', () => {
    expect(parse({ q: 'who approved it?' })).toEqual({ q: 'who approved it?' });
  });

  it('rejects a repeated q as a 400 instead of crashing on .trim()', () => {
    expect(() => parse({ q: ['a', 'b'] })).toThrow(BadRequestException);
  });

  it('says q was given more than once, rather than that it is missing', () => {
    try {
      parse({ q: ['a', 'b'] });
      throw new Error('expected a BadRequestException');
    } catch (error) {
      expect(JSON.stringify((error as BadRequestException).getResponse())).toContain(
        'exactly once',
      );
    }
  });

  it('rejects an object-valued q, which the extended parser can produce', () => {
    // Unreachable under Express 5's default parser; the schema should not depend on which is configured.
    expect(() => parse({ q: { x: '1' } })).toThrow(BadRequestException);
  });

  it('rejects a missing q', () => {
    expect(() => parse({})).toThrow(BadRequestException);
  });

  it('rejects a q that is only whitespace', () => {
    expect(() => parse({ q: '   ' })).toThrow(BadRequestException);
  });

  it('trims the query it passes on', () => {
    expect(parse({ q: '  spaced  ' }).q).toBe('spaced');
  });

  it('names the offending field in the error', () => {
    try {
      parse({ q: 'ok', k: '999' });
      throw new Error('expected a BadRequestException');
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      const response = (error as BadRequestException).getResponse();
      expect(JSON.stringify(response)).toContain('k');
    }
  });

  it('coerces k from its string form and keeps it optional', () => {
    expect(parse({ q: 'x', k: '3' }).k).toBe(3);
    expect(parse({ q: 'x' }).k).toBeUndefined();
  });

  it('holds the range that keeps one request from scanning the whole index', () => {
    expect(() => parse({ q: 'x', k: '0' })).toThrow(BadRequestException);
    expect(() => parse({ q: 'x', k: '51' })).toThrow(BadRequestException);
    expect(() => parse({ q: 'x', k: '2.5' })).toThrow(BadRequestException);
    expect(() => parse({ q: 'x', k: 'abc' })).toThrow(BadRequestException);
    expect(() => parse({ q: 'x', k: '' })).toThrow(BadRequestException);
  });

  it('ignores query parameters it does not know about', () => {
    expect(parse({ q: 'x', utm_source: 'readme' })).toEqual({ q: 'x' });
  });
});

describe('RagController', () => {
  it('searches for the validated question and echoes it back', async () => {
    const calls: { query: string; topK?: number }[] = [];
    const retrieval = {
      search: (query: string, topK?: number) => {
        calls.push({ query, topK });
        return Promise.resolve([]);
      },
    } as unknown as RetrievalService;

    const result = await new RagController(retrieval).search({ q: 'who approved it?', k: 3 });

    expect(calls).toEqual([{ query: 'who approved it?', topK: 3 }]);
    expect(result).toEqual({ query: 'who approved it?', results: [] });
  });
});
