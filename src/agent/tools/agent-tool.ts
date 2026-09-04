import type { RetrievedChunk } from '../../rag/retrieved-chunk.type';

export interface AgentToolInput {
  query: string;
  topK?: number;
  /** Without it a hung tool outlives `AGENT_TIMEOUT_MS`; the graph only checks between batches. */
  signal?: AbortSignal;
}

/**
 * The uniform tool shape: the graph cannot tell a sqlite-vec search from an MCP
 * server. Keep it narrow rather than widening it for one implementation.
 */
export interface AgentTool {
  readonly name: string;
  /** Shown verbatim to the planner — write it for the model, not for humans. */
  readonly description: string;
  /** JSON Schema for `AgentToolInput`, forwarded to structured-output calls. */
  readonly inputSchema: Record<string, unknown>;
  execute(input: AgentToolInput): Promise<RetrievedChunk[]>;
}

export const AGENT_TOOLS = Symbol('AGENT_TOOLS');
