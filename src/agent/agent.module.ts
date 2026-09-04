import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AiModule } from '../ai/ai.module';
import { ConfigModule } from '../config/config.module';
import { DatabaseModule } from '../database/database.module';
import { GuardrailsModule } from '../guardrails/guardrails.module';
import { McpModule } from '../integrations/mcp/mcp.module';
import { McpHostService } from '../integrations/mcp/mcp-host.service';
import { MemoryModule } from '../memory/memory.module';
import { RagModule } from '../rag/rag.module';
import { ObservabilityModule } from '../observability/observability.module';
import { RepositoriesModule } from '../repositories/repositories.module';
import { AppConfigService } from '../config/app-config.service';
import { AgentController } from './agent.controller';
import { AgentGraphService } from './agent-graph.service';
import { AskThrottlerGuard, throttlerOptions } from './ask-throttler.guard';
import { QuotaFallbackService } from './quota-fallback.service';
import { agentCheckpointerProvider } from './checkpointing/agent-checkpointer';
import { RunReplayService } from './replay/run-replay.service';
import { ExampleQuestionsService } from './examples/example-questions.service';
import { ExecuteNode } from './nodes/execute.node';
import { PlanNode } from './nodes/plan.node';
import { RecallNode } from './nodes/recall.node';
import { RememberNode } from './nodes/remember.node';
import { ReflectNode } from './nodes/reflect.node';
import { SynthesizeNode } from './nodes/synthesize.node';
import { TriageNode } from './nodes/triage.node';
import { AGENT_TOOLS, type AgentTool } from './tools/agent-tool';
import {
  AllSourcesSearchTool,
  ChatSearchTool,
  MailSearchTool,
  NotesSearchTool,
} from './tools/source-search.tool';
import { ToolRegistry } from './tools/tool-registry';

@Module({
  imports: [
    ConfigModule,
    AiModule,
    RagModule,
    ObservabilityModule,
    RepositoriesModule,
    MemoryModule,
    McpModule,
    GuardrailsModule,
    // Only for `agentCheckpointerProvider`, which shares the live connection.
    DatabaseModule,
    // In-memory storage: one container, so the limit is a brake on a burst that
    // resets on restart, not a durable budget.
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [AppConfigService],
      // `ThrottlerModule` is `@Global`, so this registration also serves
      // `RagController`'s search limit.
      useFactory: throttlerOptions,
    }),
  ],
  controllers: [AgentController],
  providers: [
    AskThrottlerGuard,
    QuotaFallbackService,
    RunReplayService,
    ExampleQuestionsService,
    MailSearchTool,
    ChatSearchTool,
    NotesSearchTool,
    AllSourcesSearchTool,
    {
      // Async because MCP tools are only known once each server has been asked. Nest
      // resolves the promise before `ToolRegistry` is constructed, so the registry
      // still builds its map once from a complete list.
      provide: AGENT_TOOLS,
      useFactory: async (mcp: McpHostService, ...tools: AgentTool[]) => [
        ...tools,
        ...(await mcp.discoverTools()),
      ],
      inject: [
        McpHostService,
        MailSearchTool,
        ChatSearchTool,
        NotesSearchTool,
        AllSourcesSearchTool,
      ],
    },
    ToolRegistry,
    agentCheckpointerProvider,
    RecallNode,
    TriageNode,
    PlanNode,
    ExecuteNode,
    ReflectNode,
    SynthesizeNode,
    RememberNode,
    AgentGraphService,
  ],
  exports: [AgentGraphService, ToolRegistry],
})
export class AgentModule {}
