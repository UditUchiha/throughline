import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { AppConfigService } from '../config/app-config.service';
import { LLM_SERVICE } from '../ai/llm/llm.constants';
import type { ChatResult, LlmService } from '../ai/llm/llm.types';
import { EMBEDDING_SERVICE, type EmbeddingProvider } from '../embeddings/embedding.types';
import { MEMORY_REPOSITORY } from '../repositories/ports/tokens';
import type { FactOrigin, MemoryRepository } from '../repositories/ports/memory.repository';
import { parseJsonObject } from '../agent/structured-output';
import { MEMORY_KINDS, type MemoryCandidate, type MemoryFact } from './memory.types';

const MAX_CANDIDATES_PER_RUN = 3;

// A "fact" that needs a paragraph is a summary.
const MAX_FACT_CHARS = 200;

// 64 capped facts stay well inside any provider's input limit, and a failure costs one batch.
const CONSOLIDATION_EMBED_BATCH = 64;

const EXTRACTION_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    facts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
            description: 'One durable fact, stated in the third person about the user.',
          },
          kind: { type: 'string', enum: [...MEMORY_KINDS] },
          importance: {
            type: 'number',
            description: '0 to 1. How much this should shape future answers.',
          },
        },
        required: ['text', 'kind', 'importance'],
        additionalProperties: false,
      },
    },
  },
  required: ['facts'],
  additionalProperties: false,
};

// `.catch([])` turns a non-iterable `facts` into "nothing worth remembering" instead of a
// throw. Per-fact fields stay loose because `toCandidates` validates each one.
const extractionResponseSchema = z.object({
  facts: z
    .array(
      z.object({
        text: z.string().optional(),
        kind: z.string().optional(),
        importance: z.number().optional(),
      }),
    )
    .catch([]),
});

const EXTRACTION_PROMPT = `You decide what is worth remembering about a person across future conversations.

You are given one exchange: what the user asked and what the assistant answered. Propose only
facts that would still be true and still be useful weeks from now.

Remember these:
- "preference" — how the user wants to be answered, or what they care about. Stated by them,
  not guessed from one question.
- "relationship" — a durable fact about who the user is or what they work on.
- "correction" — the user telling you something you had wrong. These matter most.

Do NOT remember:
- Anything already in the searchable corpus. The corpus is the source of truth for company
  facts; storing them again is duplication, not memory.
- The question itself, the answer itself, or a summary of either.
- One-off intent ("wants to know who approved it"). Wanting an answer now says nothing about
  what to do later.
- Anything you inferred. If the user did not say it, it is not a fact about them.

Most exchanges contain nothing worth remembering. Returning an empty list is the normal,
correct answer — propose a fact only when you would bet on it still mattering next month.

Score importance honestly: 0.9 for a correction the user made, 0.7 for a preference they
stated outright, 0.3 for something merely implied. Reply with JSON only.`;

// Contractions are listed because `\bi\b` does not match "I'm". Matching the "i" in "i.e."
// errs the right way: a spurious extraction wastes a call, a missed one loses a fact.
const SELF_REFERENCE =
  /\b(?:i|i'm|i've|i'd|i'll|me|my|mine|myself|we|we're|we've|we'd|we'll|us|our|ours|ourselves)\b/i;

/**
 * Whether a question discloses anything about the person asking. Gating extraction on this
 * saves a model call on corpus-style questions (which never yield a fact about the visitor)
 * and means retrieved document text alone can never trigger a write to durable memory.
 */
export function mentionsSelf(question: string): boolean {
  return SELF_REFERENCE.test(question);
}

/**
 * Long-term memory: extract → score → deduplicate → store, plus recall and consolidation.
 * Every stage that discards something increments a funnel counter. Nothing here throws at
 * its caller: the run has already answered, so a failed extraction must cost it nothing.
 */
@Injectable()
export class LongTermMemoryService {
  private readonly logger = new Logger(LongTermMemoryService.name);

  constructor(
    private readonly config: AppConfigService,
    @Inject(LLM_SERVICE) private readonly llm: LlmService,
    @Inject(EMBEDDING_SERVICE) private readonly embeddings: EmbeddingProvider,
    @Inject(MEMORY_REPOSITORY) private readonly facts: MemoryRepository,
  ) {}

  /**
   * Facts relevant to the question, closest first. This is the only caller that stamps
   * `lastUsedAt`. `search` returns the k nearest however far away, so the distance filter
   * must run before the stamp, or every fact is "used" on every run and decay never fires.
   */
  async recall(question: string, signal?: AbortSignal): Promise<MemoryFact[]> {
    if (!this.config.longTermMemory) return [];
    if ((await this.facts.countFacts()) === 0) return [];

    const [embedding] = await this.embeddings.embed([question], signal);
    const hits = await this.facts.search(embedding, this.config.memoryTopK);

    const relevant = hits.filter((hit) => hit.distance <= this.config.memoryRecallDistance);
    if (relevant.length === 0) return [];

    const recalled = relevant.map((hit) => hit.fact);
    await this.facts.markUsed(recalled.map((fact) => fact.id));
    return recalled;
  }

  /** Runs the funnel over one finished exchange; `merged` facts count as written too. */
  async remember(
    exchange: { question: string; answer: string },
    origin: FactOrigin,
    signal?: AbortSignal,
  ): Promise<{ stored: MemoryFact[]; merged: MemoryFact[] }> {
    try {
      // Uncounted: a switched-off feature is not a funnel rejection.
      if (!this.config.longTermMemory) return { stored: [], merged: [] };

      // Before the model call, which is the saving.
      if (!mentionsSelf(exchange.question)) {
        await this.facts.incrementFunnel('skippedNoSelfReference');
        return { stored: [], merged: [] };
      }

      const candidates = await this.extract(exchange, signal);
      if (candidates.length === 0) return { stored: [], merged: [] };

      await this.facts.incrementFunnel('proposed', candidates.length);

      const kept = candidates.filter(
        (candidate) => candidate.importance >= this.config.memoryImportanceFloor,
      );
      const dropped = candidates.length - kept.length;
      if (dropped > 0) await this.facts.incrementFunnel('droppedLowImportance', dropped);
      if (kept.length === 0) return { stored: [], merged: [] };

      const stored: MemoryFact[] = [];
      const merged: MemoryFact[] = [];

      for (const candidate of kept) {
        const outcome = await this.storeOrMerge(candidate, origin, signal);
        if (outcome.kind === 'stored') stored.push(outcome.fact);
        else if (outcome.kind === 'merged') merged.push(outcome.fact);
      }

      return { stored, merged };
    } catch (error) {
      // The answer is already on the wire; losing a fact beats failing the run.
      this.logger.warn(
        `Long-term memory extraction failed for run ${origin.runId}: ` +
          `${error instanceof Error ? error.message : String(error)}`,
      );
      return { stored: [], merged: [] };
    }
  }

  /**
   * Merges near-duplicates and forgets what has aged out. Write-time dedup only compares
   * against what existed then, so facts written apart can still drift into duplicates.
   */
  async consolidate(): Promise<{ merged: number; forgotten: number }> {
    // Merging costs an embedding call per fact; a switched-off feature should not pay it.
    if (!this.config.longTermMemory) return { merged: 0, forgotten: 0 };

    const forgotten = await this.forgetStale();
    const merged = await this.mergeNearDuplicates();
    if (merged > 0 || forgotten > 0) {
      this.logger.log(`Memory consolidation: merged=${merged} forgotten=${forgotten}`);
    }
    return { merged, forgotten };
  }

  private async extract(
    exchange: { question: string; answer: string },
    signal?: AbortSignal,
  ): Promise<MemoryCandidate[]> {
    const user = [
      `User asked: ${exchange.question}`,
      '',
      `Assistant answered: ${exchange.answer}`,
    ].join('\n');

    const result = await this.llm.chat([{ role: 'user', content: user }], {
      system: EXTRACTION_PROMPT,
      tier: 'fast',
      jsonSchema: EXTRACTION_SCHEMA,
      signal,
    });

    return this.toCandidates(result);
  }

  private toCandidates(result: ChatResult): MemoryCandidate[] {
    const parsed = parseJsonObject(result.text, extractionResponseSchema);
    if (!parsed) {
      this.logger.warn(`Unparseable memory extraction, remembering nothing: ${result.text}`);
      return [];
    }

    const candidates: MemoryCandidate[] = [];
    for (const raw of parsed.facts ?? []) {
      const text = raw.text?.trim();
      if (!text || text.length > MAX_FACT_CHARS) continue;
      if (typeof raw.importance !== 'number' || Number.isNaN(raw.importance)) continue;

      const kind = MEMORY_KINDS.find((known) => known === raw.kind);
      if (!kind) continue;

      candidates.push({
        text,
        kind,
        // A model that returns 5 would otherwise clear every floor.
        importance: Math.min(Math.max(raw.importance, 0), 1),
      });
    }

    return candidates.slice(0, MAX_CANDIDATES_PER_RUN);
  }

  private async storeOrMerge(
    candidate: MemoryCandidate,
    origin: FactOrigin,
    signal?: AbortSignal,
  ): Promise<{ kind: 'stored' | 'merged' | 'skipped'; fact: MemoryFact }> {
    const [embedding] = await this.embeddings.embed([candidate.text], signal);
    const [nearest] = await this.facts.search(embedding, 1);

    if (nearest && nearest.distance <= this.config.memoryDedupDistance) {
      const bumped = await this.facts.recordRestatement(nearest.fact.id);
      if (bumped) {
        await this.facts.incrementFunnel('mergedDuplicate');
        return { kind: 'merged', fact: bumped };
      }
      // Deleted by a concurrent consolidation; store it as new.
    }

    const fact = await this.facts.insert(candidate, embedding, origin);
    await this.facts.incrementFunnel('stored');
    return { kind: 'stored', fact };
  }

  private async forgetStale(): Promise<number> {
    const cutoff = new Date(
      Date.now() - this.config.memoryTtlDays * 24 * 60 * 60 * 1000,
    ).toISOString();

    const stale = await this.facts.findUnusedSince(cutoff);
    if (stale.length === 0) return 0;

    await this.facts.delete(stale.map((fact) => fact.id));
    return stale.length;
  }

  // The fact table grows without bound, and one oversized request would fail every pass.
  private async embedInBatches(texts: string[]): Promise<number[][]> {
    const embeddings: number[][] = [];
    for (let i = 0; i < texts.length; i += CONSOLIDATION_EMBED_BATCH) {
      embeddings.push(
        ...(await this.embeddings.embed(texts.slice(i, i + CONSOLIDATION_EMBED_BATCH))),
      );
    }
    return embeddings;
  }

  /** Oldest wins; the survivor absorbs the loser's `accessCount` via restatements. */
  private async mergeNearDuplicates(): Promise<number> {
    const facts = await this.facts.all();
    if (facts.length < 2) return 0;

    const embeddings = await this.embedInBatches(facts.map((fact) => fact.text));
    const survivors: { fact: MemoryFact; embedding: number[] }[] = [];
    const doomed: number[] = [];
    let merges = 0;

    for (const [index, fact] of facts.entries()) {
      const embedding = embeddings[index];
      const match = survivors.find(
        (survivor) => l2Distance(survivor.embedding, embedding) <= this.config.memoryDedupDistance,
      );

      if (!match) {
        survivors.push({ fact, embedding });
        continue;
      }

      for (let i = 0; i < fact.accessCount; i += 1) {
        await this.facts.recordRestatement(match.fact.id);
      }
      doomed.push(fact.id);
      merges += 1;
    }

    if (doomed.length > 0) await this.facts.delete(doomed);
    return merges;
  }
}

// L2, matching `vec0`, so consolidation and write-time dedup share one threshold scale.
function l2Distance(a: number[], b: number[]): number {
  let total = 0;
  for (let i = 0; i < a.length; i += 1) {
    const delta = a[i] - b[i];
    total += delta * delta;
  }
  return Math.sqrt(total);
}
