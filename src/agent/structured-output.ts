import type { ZodType, z } from 'zod';

/**
 * Extracts a JSON object from a model response and validates it against a schema,
 * returning `null` on failure so each node's fallback runs.
 *
 * `response_format: json_schema` is still sent; this is the safety net for hosts
 * that fence the object, prepend prose, or (on retry) ignore the format entirely.
 */
export function parseJsonObject<S extends ZodType>(text: string, schema: S): z.infer<S> | null {
  const candidates = [text.trim(), stripCodeFence(text), extractBracedSpan(text)];

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const parsed: unknown = JSON.parse(candidate);
      // Validated per candidate: an earlier span can parse to an unrelated object
      // while the real answer sits in a later fence.
      const result = schema.safeParse(parsed);
      if (result.success) return result.data;
    } catch {
      // Fall through to the next extraction.
    }
  }
  return null;
}

function stripCodeFence(text: string): string | null {
  const match = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  return match ? match[1].trim() : null;
}

function extractBracedSpan(text: string): string | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return start !== -1 && end > start ? text.slice(start, end + 1) : null;
}
