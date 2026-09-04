import { Injectable, Logger } from '@nestjs/common';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { load as parseYaml } from 'js-yaml';
import { AppConfigService } from '../../config/app-config.service';
import {
  ledgerQuestionSchema,
  questionsFileSchema,
  type ExampleQuestion,
} from './example-question';

/**
 * Serves the authored question set as the UI's one-click examples. An endpoint
 * because the UI deploys separately and the corpus is only on the API's disk.
 * The projection to {@link ExampleQuestion} keeps the answer key on the server.
 */
@Injectable()
export class ExampleQuestionsService {
  private readonly logger = new Logger(ExampleQuestionsService.name);
  private questions: ExampleQuestion[] = [];
  private loadedStamp = -1;
  private warnedMissing = false;

  constructor(private readonly config: AppConfigService) {
    this.refresh();
  }

  list(): ExampleQuestion[] {
    this.refresh();
    return this.questions;
  }

  /** Re-reads when the mtime moves: `nest start --watch` does not watch `corpus/`. */
  private refresh(): void {
    const path = this.config.corpusQuestionsPath;

    if (!existsSync(path)) {
      // Once per absence: `list()` refreshes on every request.
      if (!this.warnedMissing) {
        this.logger.warn(`No question set at "${path}" — GET /agent/examples will be empty`);
        this.warnedMissing = true;
      }
      this.questions = [];
      this.loadedStamp = -1;
      return;
    }
    this.warnedMissing = false;

    const stamp = statSync(path).mtimeMs;
    if (stamp === this.loadedStamp) return;

    try {
      const file = questionsFileSchema.parse(parseYaml(readFileSync(path, 'utf8')));
      this.questions = this.projectRows(file.questions, path);
      this.loadedStamp = stamp;
      this.logger.log(`Loaded ${this.questions.length} example question(s) from ${path}`);
    } catch (error) {
      // The agent does not depend on this file, so a bad ledger must not fail boot.
      this.logger.error(
        `Could not read "${path}": ${error instanceof Error ? error.message : error}`,
      );
      this.questions = [];
      this.loadedStamp = stamp;
    }
  }

  /** Per row, so one unparseable question cannot empty the UI's entry point. */
  private projectRows(rows: unknown[], path: string): ExampleQuestion[] {
    const projected: ExampleQuestion[] = [];
    const skipped: string[] = [];

    for (const [index, row] of rows.entries()) {
      const result = ledgerQuestionSchema.safeParse(row);
      if (!result.success) {
        const id = describeRow(row) ?? `#${index}`;
        skipped.push(`${id} (${result.error.issues.map((issue) => issue.message).join('; ')})`);
        continue;
      }

      const q = result.data;
      projected.push({
        id: q.id,
        question: q.question,
        category: q.category,
        requiredSources: q.requiredSources,
        minHops: q.minHops,
        expectedAbstention: q.expectedAbstention,
      });
    }

    if (skipped.length > 0) {
      this.logger.warn(`Skipped ${skipped.length} question(s) in "${path}": ${skipped.join(', ')}`);
    }

    return projected;
  }
}

function describeRow(row: unknown): string | null {
  if (typeof row !== 'object' || row === null) return null;
  const { id } = row as { id?: unknown };
  return typeof id === 'string' && id.length > 0 ? id : null;
}
