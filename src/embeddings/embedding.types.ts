export interface EmbeddingProvider {
  // `signal` lets the run's deadline bound retrieval, not only model calls.
  embed(texts: string[], signal?: AbortSignal): Promise<number[][]>;
  readonly dimensions: number;
  readonly modelId: string;
}

export const EMBEDDING_SERVICE = Symbol('EMBEDDING_SERVICE');

// Qualified by provider: the same model name on two hosts may not give the same vectors.
export function embeddingModelId(provider: string, model: string): string {
  return `${provider}/${model}`;
}

// Stored in index_meta by IndexingService and compared at boot by DatabaseModule; both must use this.
export function embeddingIdentity(modelId: string, dimensions: number): string {
  return `${modelId}:${dimensions}`;
}
