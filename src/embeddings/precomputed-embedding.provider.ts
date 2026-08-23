import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AppConfigService } from '../config/app-config.service';
import type { EmbeddingProvider } from './embedding.types';

// Written by `pnpm corpus:vectors`. modelId/dimensions describe the vectors, not the
// environment replaying them, and become the index_meta identity.
export interface PrecomputedVectorFile {
  modelId: string;
  dimensions: number;
  generatedAt: string;
  /** sha256 of the exact chunk text → little-endian float32 vector, base64. */
  vectors: Record<string, string>;
}

export function vectorKey(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function encodeVector(values: number[]): string {
  return Buffer.from(Float32Array.from(values).buffer).toString('base64');
}

export function decodeVector(encoded: string): number[] {
  const bytes = Buffer.from(encoded, 'base64');
  // Buffer.from may return a view into a pooled ArrayBuffer, so byteOffset is not always 0.
  const floats = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  return Array.from(floats);
}

/**
 * Replays committed embeddings so the Docker image can build its index with no key or
 * network. Build-time only: questions are not in the artifact, so a search throws
 * rather than returning a fake vector. Keys are hashes of the exact chunk text, so a
 * changed corpus or CHUNK_SIZE fails on the first missing chunk.
 */
@Injectable()
export class PrecomputedEmbeddingProvider implements EmbeddingProvider {
  private readonly logger = new Logger(PrecomputedEmbeddingProvider.name);
  private readonly path: string;
  private readonly vectors: Map<string, number[]>;
  readonly dimensions: number;
  readonly modelId: string;

  constructor(config: AppConfigService) {
    this.path = resolve(config.embeddingVectorsPath);

    if (!existsSync(this.path)) {
      throw new Error(
        `EMBEDDING_PROVIDER=precomputed needs the vector artifact at "${this.path}", ` +
          `which does not exist. Generate it with \`pnpm corpus:vectors\` (needs an ` +
          `embedding key, ~172 calls) and commit it.`,
      );
    }

    const file = parseVectorFile(readFileSync(this.path, 'utf8'), this.path);
    this.modelId = file.modelId;
    this.dimensions = file.dimensions;
    this.vectors = new Map(
      Object.entries(file.vectors).map(([key, encoded]) => [key, decodeVector(encoded)]),
    );

    this.logger.log(
      `Embedding provider: precomputed (${this.modelId}, ${this.dimensions}d, ` +
        `${this.vectors.size} vectors, generated ${file.generatedAt})`,
    );
  }

  get size(): number {
    return this.vectors.size;
  }

  embed(texts: string[]): Promise<number[][]> {
    return Promise.resolve(texts.map((text) => this.lookup(text)));
  }

  private lookup(text: string): number[] {
    const found = this.vectors.get(vectorKey(text));
    if (found) return found;

    const preview = text.slice(0, 120).replace(/\s+/g, ' ');
    throw new Error(
      `No precomputed vector for "${preview}…". The artifact at "${this.path}" does not ` +
        `cover this text — regenerate it with \`pnpm corpus:vectors\` if the corpus or ` +
        `CHUNK_SIZE changed, and note that EMBEDDING_PROVIDER=precomputed cannot embed ` +
        `anything outside the corpus (a question, a memory fact).`,
    );
  }
}

// `dimensions` sizes the vec_chunks table, which sqlite refuses to create at zero or below.
const vectorFileSchema = z.object({
  modelId: z.string().min(1),
  dimensions: z.number().int().positive(),
  generatedAt: z.string().min(1),
  vectors: z.record(z.string(), z.string()),
});

function parseVectorFile(raw: string, path: string): PrecomputedVectorFile {
  const parsed = vectorFileSchema.safeParse(JSON.parse(raw) as unknown);

  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(
      `"${path}" is not a valid vector artifact (${detail}) — regenerate it with ` +
        `\`pnpm corpus:vectors\``,
    );
  }

  return parsed.data;
}
