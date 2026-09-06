import { Logger } from '@nestjs/common';
import type { Client } from '@modelcontextprotocol/sdk/client';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import type { CorpusSource } from '../../common/types/knowledge.types';
import type { AgentTool, AgentToolInput } from '../../agent/tools/agent-tool';
import type { RetrievedChunk } from '../../rag/retrieved-chunk.type';
import { toRetrievedChunks } from './mcp-results';
import { validateToolArguments, type ToolSchemaShape } from './mcp-tool-shape';

/** Resolved once at boot, so a search costs no schema inspection. */
export interface McpToolBinding {
  client: Client;
  /** Tool-name prefix and `evidenceId` namespace. */
  serverName: string;
  /** Not the name the planner sees. */
  remoteToolName: string;
  description: string;
  schema: ToolSchemaShape;
  queryArg: string;
  topKArg: string | null;
  source: CorpusSource;
  topK: number;
  timeoutMs: number;
}

/** Same as the corpus tools': the planner writes a question, never the remote tool's arguments. */
const INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description: 'Natural-language search query, phrased as the information being sought.',
    },
  },
  required: ['query'],
  additionalProperties: false,
};

/**
 * Built by `McpHostService`, not Nest, because tools are known only after discovery.
 * Only a query and a result cap go out, so retrieved text can never become an MCP argument.
 */
export class McpSearchTool implements AgentTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema = INPUT_SCHEMA;

  private readonly logger = new Logger(McpSearchTool.name);

  constructor(private readonly binding: McpToolBinding) {
    // The registry throws on duplicate names, and two servers may both expose `search`.
    this.name = `${binding.serverName}_${binding.remoteToolName}`;
    this.description = binding.description;
  }

  async execute(input: AgentToolInput): Promise<RetrievedChunk[]> {
    const topK = input.topK ?? this.binding.topK;
    const args: Record<string, unknown> = { [this.binding.queryArg]: input.query };
    if (this.binding.topKArg) args[this.binding.topKArg] = topK;

    validateToolArguments(args, this.binding.schema);

    const result = await this.binding.client.callTool(
      { name: this.binding.remoteToolName, arguments: args },
      // Narrows the return type away from the legacy `toolResult` shape.
      CallToolResultSchema,
      {
        // The run's signal bounds a hung server; the timeout covers calls without one.
        signal: input.signal,
        timeout: this.binding.timeoutMs,
      },
    );

    const chunks = toRetrievedChunks(result, {
      namespace: this.binding.serverName,
      source: this.binding.source,
      topK,
    });

    this.logger.debug(`${this.name} returned ${chunks.length} passage(s)`);
    return chunks;
  }
}
