import type { Logger } from '@nestjs/common';
import type { Client } from '@modelcontextprotocol/sdk/client';
import type { AgentTool } from '../../agent/tools/agent-tool';
import type { McpServerConfig } from '../../config/env.schema';
import { McpSearchTool, type McpToolBinding } from './mcp-search.tool';
import { readToolSchema, resolveQueryArg, resolveTopKArg } from './mcp-tool-shape';

export interface DiscoveredTool {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export interface BindOptions {
  topK: number;
  timeoutMs: number;
}

/**
 * Discovery is not consent: only tools named in `allowTools` are registered. A
 * server that can search a vault can usually also write to it, and an unregistered
 * tool cannot be selected however persuaded the model is.
 */
export function bindDiscoveredTools(
  client: Client,
  server: McpServerConfig,
  discovered: DiscoveredTool[],
  options: BindOptions,
  logger: Logger,
): AgentTool[] {
  const allowed = new Set(server.allowTools);

  const skipped = discovered.filter((tool) => !allowed.has(tool.name)).map((tool) => tool.name);
  if (skipped.length > 0) {
    logger.log(
      `MCP server "${server.name}" also exposes ${skipped.join(', ')} — not in allowTools, ignored`,
    );
  }

  const missing = server.allowTools.filter(
    (name) => !discovered.some((tool) => tool.name === name),
  );
  if (missing.length > 0) {
    logger.warn(
      `MCP server "${server.name}" does not expose allowlisted tool(s): ${missing.join(', ')}`,
    );
  }

  const bound: AgentTool[] = [];

  for (const tool of discovered) {
    if (!allowed.has(tool.name)) continue;

    const schema = readToolSchema(tool.inputSchema);
    if (!schema) {
      logger.warn(
        `Tool "${tool.name}" on "${server.name}" has an input schema this host cannot read; skipped`,
      );
      continue;
    }

    const queryArg = resolveQueryArg(schema, server.queryArg);
    if (!queryArg) {
      // The planner would keep choosing a tool that searches for nothing.
      logger.warn(
        `Tool "${tool.name}" on "${server.name}" has no identifiable query parameter; skipped. ` +
          'Set queryArg on that server to name it explicitly.',
      );
      continue;
    }

    const topKArg = resolveTopKArg(schema);

    // `AgentTool` supplies only a query and a cap; any other required argument
    // would fail every call.
    const supplied = new Set([queryArg, ...(topKArg ? [topKArg] : [])]);
    const unmet = schema.required.filter((name) => !supplied.has(name));
    if (unmet.length > 0) {
      logger.warn(
        `Tool "${tool.name}" on "${server.name}" requires argument(s) this host cannot supply: ` +
          `${unmet.join(', ')}; skipped.`,
      );
      continue;
    }

    const binding: McpToolBinding = {
      client,
      serverName: server.name,
      remoteToolName: tool.name,
      description: describeForPlanner(tool.description, server),
      schema,
      queryArg,
      topKArg,
      source: server.source,
      topK: options.topK,
      timeoutMs: options.timeoutMs,
    };

    bound.push(new McpSearchTool(binding));
  }

  return bound;
}

/** The source is appended so the planner sees a connector as another way into a source it already reasons about. */
function describeForPlanner(description: string | undefined, server: McpServerConfig): string {
  const own = description?.trim() || `Search the ${server.name} connector.`;
  return `${own} Live connector; results are filed as ${server.source}.`;
}
