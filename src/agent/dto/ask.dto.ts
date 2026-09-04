import { z } from 'zod';

// Capped so one caller cannot spend the run budget tokenising junk.
export const askRequestSchema = z.object({
  question: z.string().trim().min(3).max(1000),
  // Omitted: the server mints one and reports it on `run_started`.
  sessionId: z.string().min(1).max(200).optional(),
});

export type AskRequest = z.infer<typeof askRequestSchema>;
