import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module';
import { RepositoriesModule } from '../repositories/repositories.module';
import { LangSmithTracing } from './langsmith-tracing.service';
import { TraceCollector } from './trace-collector.service';
import { UsageService } from './usage.service';

@Module({
  imports: [ConfigModule, RepositoriesModule],
  providers: [LangSmithTracing, TraceCollector, UsageService],
  exports: [LangSmithTracing, TraceCollector, UsageService],
})
export class ObservabilityModule {}
