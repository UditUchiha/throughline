import type { MemoryRef } from './agent.types';

/**
 * Separates a recalled session turn from a durable fact; both travel on
 * `memory_read` and sit in `state.memoryUsed`.
 */
export const SESSION_TURN_KIND = 'session_turn';

export function rememberedFacts(memoryUsed: MemoryRef[]): MemoryRef[] {
  return memoryUsed.filter((ref) => ref.kind !== SESSION_TURN_KIND);
}

/**
 * `null` rather than '' so callers append no heading: an empty one reads to a
 * model as "we found nothing about this person".
 */
export function renderMemoryBlock(memoryUsed: MemoryRef[]): string | null {
  const facts = rememberedFacts(memoryUsed);
  if (facts.length === 0) return null;

  return facts.map((fact) => `- (${fact.kind}) ${fact.text}`).join('\n');
}
