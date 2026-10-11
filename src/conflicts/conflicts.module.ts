import { Module } from '@nestjs/common';
import { RepositoriesModule } from '../repositories/repositories.module';
import { LlmModule } from '../ai/llm/llm.module';
import { ConflictJudge } from './conflict-judge.service';
import { ConflictScanner } from './conflict-scanner.service';

// No controller: a scan costs one model call per document, too much to expose publicly.
// The entry point is `pnpm scan:conflicts`.
@Module({
  imports: [RepositoriesModule, LlmModule],
  providers: [ConflictScanner, ConflictJudge],
  exports: [ConflictScanner],
})
export class ConflictsModule {}
