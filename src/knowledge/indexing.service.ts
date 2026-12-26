import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import {
  EMBEDDING_SERVICE,
  embeddingIdentity,
  type EmbeddingProvider,
} from '../embeddings/embedding.types';
import {
  ARTICLE_REPOSITORY,
  CHUNK_REPOSITORY,
  EMBEDDING_REPOSITORY,
  INDEX_STATE_REPOSITORY,
} from '../repositories/ports/tokens';
import type { ArticleRepository } from '../repositories/ports/article.repository';
import type { ChunkRepository } from '../repositories/ports/chunk.repository';
import type { EmbeddingRepository } from '../repositories/ports/embedding.repository';
import type { IndexStateRepository } from '../repositories/ports/index-state.repository';
import { chunkText } from './chunker';
import { loadMarkdownArticles } from './markdown-loader';

export interface ReindexSummary {
  indexed: string[];
  skipped: string[];
  removed: string[];
  totalChunks: number;
}

@Injectable()
export class IndexingService {
  private readonly logger = new Logger(IndexingService.name);

  constructor(
    private readonly config: AppConfigService,
    @Inject(EMBEDDING_SERVICE) private readonly embeddingsService: EmbeddingProvider,
    @Inject(ARTICLE_REPOSITORY)
    private readonly articleRepository: ArticleRepository,
    @Inject(CHUNK_REPOSITORY) private readonly chunkRepository: ChunkRepository,
    @Inject(EMBEDDING_REPOSITORY)
    private readonly embeddingRepository: EmbeddingRepository,
    @Inject(INDEX_STATE_REPOSITORY)
    private readonly indexStateRepository: IndexStateRepository,
  ) {}

  // A reindex spans many unlocked statements, so concurrent callers share one run.
  private inFlight: Promise<ReindexSummary> | null = null;

  async reindexAll(): Promise<ReindexSummary> {
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.doReindexAll().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async doReindexAll(): Promise<ReindexSummary> {
    const articles = loadMarkdownArticles(this.config.knowledgePath);
    const summary: ReindexSummary = {
      indexed: [],
      skipped: [],
      removed: [],
      totalChunks: 0,
    };

    await this.assertCorpusPresent(articles);
    await this.removeDeletedArticles(articles, summary);

    for (const loaded of articles) {
      const existingState = await this.indexStateRepository.get(loaded.path);
      if (existingState && existingState.checksum === loaded.checksum) {
        summary.skipped.push(loaded.path);
        continue;
      }

      const texts = chunkText(loaded.content, this.config.chunkSize, this.config.chunkOverlap);
      // Before the old chunks go, so a refused embedding leaves the document searchable.
      const embeddings = await this.embeddingsService.embed(texts);

      if (summary.indexed.length === 0) {
        // With the first vectors, not after the last: an interrupted build is checked at boot too.
        await this.indexStateRepository.setMeta(
          'embedding_identity',
          embeddingIdentity(this.embeddingsService.modelId, this.embeddingsService.dimensions),
        );
      }

      const existingArticle = await this.articleRepository.findByPath(loaded.path);
      if (existingArticle) {
        const oldChunks = await this.chunkRepository.findByArticleId(existingArticle.id);
        if (oldChunks.length > 0) {
          await this.embeddingRepository.deleteByChunkIds(oldChunks.map((c) => c.id));
        }
        await this.chunkRepository.deleteByArticleId(existingArticle.id);
      }

      const article = await this.articleRepository.upsert({
        title: loaded.title,
        path: loaded.path,
        checksum: loaded.checksum,
      });

      const chunks = await this.chunkRepository.insertMany(
        article.id,
        texts.map((text, i) => ({
          chunkIndex: i,
          text,
          source: loaded.source ?? null,
          docId: loaded.docId ?? null,
        })),
      );

      await this.embeddingRepository.insertMany(
        chunks.map((c, i) => ({ chunkId: c.id, embedding: embeddings[i] })),
      );

      await this.indexStateRepository.upsert({
        path: loaded.path,
        lastIndexed: new Date().toISOString(),
        checksum: loaded.checksum,
      });

      this.logger.log(`Indexed "${loaded.path}" (${chunks.length} chunks)`);
      summary.indexed.push(loaded.path);
      summary.totalChunks += chunks.length;
    }

    return summary;
  }

  /**
   * Deletion is inferred from absence, so an empty or unrelated corpus directory (a bad
   * `KNOWLEDGE_PATH`, a `DATABASE_PATH` that belongs to another corpus, a missing `COPY corpus`)
   * would wipe the whole index. Throw when not one indexed document is still there.
   */
  private async assertCorpusPresent(articles: { path: string }[]): Promise<void> {
    const present = new Set(articles.map((article) => article.path));
    const indexed = await this.indexStateRepository.all();
    if (indexed.length === 0 || indexed.some((state) => present.has(state.path))) return;

    throw new Error(
      `Refusing to reindex: none of the ${indexed.length} indexed document(s) are under ` +
        `"${this.config.knowledgePath}". Continuing would delete every one of them. Check that ` +
        `KNOWLEDGE_PATH and DATABASE_PATH belong together and that the corpus is present (a ` +
        `container needs \`COPY corpus\`); to replace the corpus, delete the index deliberately.`,
    );
  }

  // vec_chunks has no FK cascade, so embeddings go before the article row.
  private async removeDeletedArticles(
    articles: { path: string }[],
    summary: ReindexSummary,
  ): Promise<void> {
    const presentPaths = new Set(articles.map((a) => a.path));
    const states = await this.indexStateRepository.all();

    for (const state of states) {
      if (presentPaths.has(state.path)) continue;

      const article = await this.articleRepository.findByPath(state.path);
      if (article) {
        const chunks = await this.chunkRepository.findByArticleId(article.id);
        if (chunks.length > 0) {
          await this.embeddingRepository.deleteByChunkIds(chunks.map((c) => c.id));
        }
        await this.articleRepository.deleteById(article.id);
      }
      await this.indexStateRepository.delete(state.path);

      this.logger.log(`Removed deleted knowledge file "${state.path}" from index`);
      summary.removed.push(state.path);
    }
  }
}
