import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Chunk } from '../common/types/knowledge.types';
import type { ChunkRepository } from '../repositories/ports/chunk.repository';
import type { EmbeddingRepository } from '../repositories/ports/embedding.repository';
import { CHUNK_REPOSITORY, EMBEDDING_REPOSITORY } from '../repositories/ports/tokens';
import { ConflictJudge } from './conflict-judge.service';
import type {
  Conflict,
  ConflictCandidate,
  ConflictReport,
  ScannedDocument,
} from './conflict.types';

export interface ScanOptions {
  /** Neighbours compared against each document. */
  neighbours?: number;
  /** Stop after this many documents. */
  limit?: number;
  /**
   * Judge only documents whose id contains one of these substrings. Neighbours still come
   * from the whole index, so a known case can be checked for one call instead of a full scan.
   */
  docIds?: string[];
  concurrency?: number;
  signal?: AbortSignal;
}

// Known supersessions rank 1st and 2nd; each extra neighbour is another chance of a false positive.
const DEFAULT_NEIGHBOURS = 3;

// Judging is IO-bound, but past this the free tiers answer 429 and retries burn the quota.
const DEFAULT_CONCURRENCY = 4;

/**
 * Finds claims in the corpus that have stopped being true, by judging each document against
 * its nearest neighbours. A fixed-shape sweep, so it does not go through the agent graph.
 */
@Injectable()
export class ConflictScanner {
  private readonly logger = new Logger(ConflictScanner.name);

  constructor(
    @Inject(CHUNK_REPOSITORY) private readonly chunks: ChunkRepository,
    @Inject(EMBEDDING_REPOSITORY) private readonly embeddings: EmbeddingRepository,
    private readonly judge: ConflictJudge,
  ) {}

  async scan(options: ScanOptions = {}): Promise<ConflictReport> {
    const neighbourCount = options.neighbours ?? DEFAULT_NEIGHBOURS;
    const candidates = await this.candidates(neighbourCount, options.limit, options.docIds);

    this.logger.log(
      `Scanning ${candidates.length} document(s) against ${neighbourCount} neighbour(s) each`,
    );

    // Indexed by candidate, not completion order, so two `--json` reports can be diffed.
    const found: Conflict[][] = Array.from({ length: candidates.length }, () => []);
    let failures = 0;
    let next = 0;

    const worker = async (): Promise<void> => {
      for (;;) {
        const index = next++;
        if (index >= candidates.length) return;
        options.signal?.throwIfAborted();

        const candidate = candidates[index];
        try {
          found[index] = await this.judge.judge(candidate, options.signal);
        } catch (error) {
          // Counted so an incomplete scan cannot read as a clean one.
          failures++;
          this.logger.warn(
            `Could not judge ${candidate.subject.docId}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    };

    const lanes = Math.max(
      1,
      Math.min(options.concurrency ?? DEFAULT_CONCURRENCY, candidates.length),
    );
    await Promise.all(Array.from({ length: lanes }, () => worker()));

    return {
      conflicts: dedupe(found.flat()),
      documentsScanned: candidates.length,
      documentsJudged: candidates.length - failures,
      failures,
    };
  }

  /** Pairs every indexed document with its nearest neighbours. No model calls. */
  private async candidates(
    neighbourCount: number,
    limit?: number,
    docIds?: string[],
  ): Promise<ConflictCandidate[]> {
    const all = await this.chunks.findAll();
    const scannable = all.filter(hasDocId);

    // Built from everything: narrowing what is judged must not narrow what it is judged against.
    const byId = new Map(scannable.map((chunk) => [chunk.id, chunk]));

    const selected =
      docIds && docIds.length > 0
        ? scannable.filter((chunk) => docIds.some((needle) => chunk.docId.includes(needle)))
        : scannable;
    const subjects = limit === undefined ? selected : selected.slice(0, limit);
    const candidates: ConflictCandidate[] = [];

    for (const subject of subjects) {
      const hits = await this.embeddings.neighbours(subject.id, neighbourCount);
      const neighbours = hits
        .map((hit) => byId.get(hit.chunkId))
        .filter(
          (chunk): chunk is Chunk & { docId: string } => chunk !== undefined && hasDocId(chunk),
        )
        // A document's own chunks are near by construction; chunk overlap is not a conflict.
        .filter((chunk) => chunk.docId !== subject.docId);

      if (neighbours.length > 0) {
        candidates.push({ subject: toScanned(subject), neighbours: neighbours.map(toScanned) });
      }
    }

    return candidates;
  }
}

function hasDocId(chunk: Chunk): chunk is Chunk & { docId: string } {
  return chunk.docId !== null;
}

function toScanned(chunk: Chunk & { docId: string }): ScannedDocument {
  return { chunkId: chunk.id, docId: chunk.docId, source: chunk.source, text: chunk.text };
}

/**
 * Collapses the same conflict found from both ends (A judged against B, then B against A).
 * Keyed by unordered pair plus topic, so two separate disagreements stay two findings.
 */
function dedupe(conflicts: Conflict[]): Conflict[] {
  const seen = new Map<string, Conflict>();
  for (const conflict of conflicts) {
    const pair = [conflict.outdated.docId, conflict.current.docId].sort().join('::');
    const key = `${pair}::${conflict.topic.trim().toLowerCase()}`;
    if (!seen.has(key)) seen.set(key, conflict);
  }
  return [...seen.values()];
}
