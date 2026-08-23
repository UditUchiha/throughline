import { z } from 'zod';

/**
 * Query string of `GET /knowledge/search`. A repeated `?q=a&q=b` arrives as an
 * array, so the value must be validated rather than trusted from `@Query()`.
 */
export const searchQuerySchema = z.object({
  q: z
    .string({
      // Omitting `q` and repeating it both fail here; "is required" would be wrong for the latter.
      error: (issue) =>
        issue.input === undefined
          ? 'Query parameter "q" is required'
          : 'Query parameter "q" must be given exactly once, as a plain string',
    })
    .trim()
    .min(1, 'Query parameter "q" must not be empty'),

  // Capped because `k` reaches sqlite-vec directly. Absent stays `undefined` (the
  // configured default applies); an empty `?k=` coerces to 0 and is refused.
  k: z.coerce.number().int().min(1).max(50).optional(),
});

export type SearchQuery = z.infer<typeof searchQuerySchema>;
