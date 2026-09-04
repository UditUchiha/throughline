import { z } from 'zod';
import { parseJsonObject } from './structured-output';

describe('parseJsonObject', () => {
  const schema = z.object({
    answer: z.string().optional(),
    items: z.array(z.object({ text: z.string().optional() })).catch([]),
  });

  describe('extraction — unchanged behaviour', () => {
    it('reads a bare JSON object', () => {
      expect(parseJsonObject('{"answer":"yes","items":[]}', schema)).toEqual({
        answer: 'yes',
        items: [],
      });
    });

    it('reads an object inside a ```json fence', () => {
      const text = '```json\n{"answer":"fenced","items":[]}\n```';

      expect(parseJsonObject(text, schema)?.answer).toBe('fenced');
    });

    it('reads an object inside an unlabelled fence', () => {
      expect(parseJsonObject('```\n{"answer":"bare fence","items":[]}\n```', schema)?.answer).toBe(
        'bare fence',
      );
    });

    it('reads an object after a chatty preamble', () => {
      const text = 'Sure! Here is the result:\n{"answer":"after prose","items":[]}';

      expect(parseJsonObject(text, schema)?.answer).toBe('after prose');
    });

    it('returns null for text with no JSON in it at all', () => {
      expect(parseJsonObject('I am afraid I cannot help with that.', schema)).toBeNull();
    });

    it('returns null for a JSON value that is not an object', () => {
      expect(parseJsonObject('"just a string"', schema)).toBeNull();
      expect(parseJsonObject('42', schema)).toBeNull();
    });
  });

  describe('schema validation', () => {
    it('rejects a field of the wrong type instead of passing it on', () => {
      expect(parseJsonObject('{"answer":3,"items":[]}', schema)).toBeNull();
    });

    it('degrades an array-shaped field that is not an array', () => {
      // `.slice()` works on a string and `.map()` does not.
      expect(parseJsonObject('{"answer":"a","items":"sq1, sq2"}', schema)).toEqual({
        answer: 'a',
        items: [],
      });
    });

    it('degrades an array whose elements are the wrong shape', () => {
      expect(parseJsonObject('{"answer":"a","items":[1,2,3]}', schema)?.items).toEqual([]);
    });

    it('keeps a valid response whose optional fields are absent', () => {
      // Nodes default each missing field; requiring them would discard a partial reply.
      expect(parseJsonObject('{"items":[]}', schema)).toEqual({ items: [] });
    });

    it('ignores fields the schema does not mention', () => {
      const parsed = parseJsonObject('{"answer":"a","items":[],"note":"extra"}', schema);

      expect(parsed).toEqual({ answer: 'a', items: [] });
    });

    it('prefers a later candidate that validates over an earlier one that only parses', () => {
      const text = '{"unrelated":true,"answer":5}\n```json\n{"answer":"real","items":[]}\n```';

      expect(parseJsonObject(text, schema)?.answer).toBe('real');
    });
  });
});
