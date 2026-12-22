import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { Client } from '@modelcontextprotocol/sdk/client';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { AgentTool } from '../../agent/tools/agent-tool';
import type { CorpusSource } from '../../common/types/knowledge.types';
import { AppConfigService } from '../../config/app-config.service';
import type { McpServerConfig } from '../../config/env.schema';
import { bindDiscoveredTools } from './mcp-binding';
import {
  createDemoVaultServer,
  DEMO_VAULT_TOOL_NAME,
  loadVault,
} from './demo/obsidian-demo.server';

const CLIENT_INFO = { name: 'throughline', version: '1.0.0' };

const DEMO_VAULT_NAME = 'obsidian';
const DEMO_VAULT_SOURCE: CorpusSource = 'notes';

/** What a visitor may see. Never the command, arguments or environment of a server. */
export interface ConnectorSummary {
  name: string;
  source: CorpusSource;
  tools: string[];
  /** True for the bundled synthetic vault. */
  sample: boolean;
}

interface Connection {
  name: string;
  client: Client;
  /** Set only for in-process demo servers; a stdio server closes with its transport. */
  server?: McpServer;
}

/**
 * Connects configured MCP servers and returns plain {@link AgentTool}s; nothing
 * above this knows MCP exists. Discovery is boot-time only: a server down at boot
 * is skipped for the process's life. A failed connection warns, never fails boot.
 * DEMO_MODE swaps transport and data, not the code path.
 */
@Injectable()
export class McpHostService implements OnModuleDestroy {
  private readonly logger = new Logger(McpHostService.name);
  private readonly connections: Connection[] = [];
  private readonly summaries: ConnectorSummary[] = [];

  constructor(private readonly config: AppConfigService) {}

  /** Called once, by the async `AGENT_TOOLS` factory in `agent.module.ts`. */
  async discoverTools(): Promise<AgentTool[]> {
    if (this.config.demoMode) {
      const ignored = this.config.mcpServers;
      if (ignored.length > 0) {
        // Otherwise a configured live vault is replaced by synthetic notes unnoticed.
        this.logger.warn(
          `DEMO_MODE is on — ignoring ${ignored.length} configured MCP server(s): ` +
            `${ignored.map((server) => server.name).join(', ')}. Set DEMO_MODE=false to connect them.`,
        );
      }
      return this.connectDemoConnectors();
    }

    const servers = this.config.mcpServers;
    if (servers.length === 0) {
      this.logger.log('No MCP servers configured; the agent runs on corpus tools only');
      return [];
    }

    const discovered = await Promise.all(servers.map((server) => this.connectLive(server)));
    return discovered.flat();
  }

  /** Connectors with at least one usable tool. */
  connectors(): ConnectorSummary[] {
    return [...this.summaries];
  }

  async onModuleDestroy(): Promise<void> {
    // Closing a stdio transport kills its child; skipping it leaks one per reload.
    for (const connection of this.connections) {
      try {
        await connection.client.close();
        await connection.server?.close();
      } catch (error) {
        this.logger.warn(`Failed to close MCP connection "${connection.name}": ${message(error)}`);
      }
    }
    this.connections.length = 0;
  }

  /** Everything is guarded: a throw here would reject the `AGENT_TOOLS` factory and fail boot. */
  private async connectDemoConnectors(): Promise<AgentTool[]> {
    const vaultPath = this.config.mcpDemoVaultPath;

    try {
      const notes = loadVault(vaultPath);
      if (notes.length === 0) {
        this.logger.warn(`Demo vault at ${vaultPath} is empty; the connector will find nothing`);
      }
      const server = createDemoVaultServer(notes);
      this.logger.log(`Demo vault loaded: ${notes.length} note(s) from ${vaultPath}`);

      const config: McpServerConfig = {
        name: DEMO_VAULT_NAME,
        command: '',
        args: [],
        env: {},
        source: DEMO_VAULT_SOURCE,
        allowTools: [DEMO_VAULT_TOOL_NAME],
      };

      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      const client = new Client(CLIENT_INFO, { capabilities: {} });
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      // Registered before binding so a failure below still closes the transport pair.
      this.connections.push({ name: DEMO_VAULT_NAME, client, server });

      const tools = await this.bind(client, config);
      this.logger.log(`Demo connector "${DEMO_VAULT_NAME}" registered ${tools.length} tool(s)`);
      return tools;
    } catch (error) {
      this.logger.error(`Demo connector unavailable: ${message(error)}`);
      return [];
    }
  }

  private async connectLive(server: McpServerConfig): Promise<AgentTool[]> {
    try {
      const transport = new StdioClientTransport({
        command: server.command,
        args: server.args,
        // Merged, not replaced: a server launched through `npx` needs PATH and HOME.
        env: { ...cleanEnvironment(process.env), ...server.env },
      });

      const client = new Client(CLIENT_INFO, { capabilities: {} });
      await withTimeout(
        client.connect(transport),
        this.config.mcpTimeoutMs,
        `connect to MCP server "${server.name}"`,
      );
      this.connections.push({ name: server.name, client });

      const tools = await this.bind(client, server);
      this.logger.log(`MCP server "${server.name}" connected; registered ${tools.length} tool(s)`);
      return tools;
    } catch (error) {
      this.logger.error(`MCP server "${server.name}" unavailable: ${message(error)}`);
      return [];
    }
  }

  private async bind(client: Client, server: McpServerConfig): Promise<AgentTool[]> {
    const { tools } = await withTimeout(
      client.listTools(),
      this.config.mcpTimeoutMs,
      `list tools on MCP server "${server.name}"`,
    );

    const bound = bindDiscoveredTools(
      client,
      server,
      tools,
      { topK: this.config.topK, timeoutMs: this.config.mcpTimeoutMs },
      this.logger,
    );
    if (bound.length > 0) {
      this.summaries.push({
        name: server.name,
        source: server.source,
        tools: bound.map((tool) => tool.name),
        sample: this.config.demoMode,
      });
    }
    return bound;
  }
}

/** Drops undefined entries so an unset variable is not passed as the string "undefined". */
function cleanEnvironment(environment: NodeJS.ProcessEnv): Record<string, string> {
  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(environment)) {
    if (value !== undefined) cleaned[key] = value;
  }
  return cleaned;
}

async function withTimeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const expiry = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${ms}ms trying to ${what}`)), ms);
  });

  try {
    return await Promise.race([work, expiry]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
