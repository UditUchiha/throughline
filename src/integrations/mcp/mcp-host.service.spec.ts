import { resolve } from 'node:path';
import { Logger } from '@nestjs/common';
import { mintEvidenceId } from '../../agent/citations';
import { ToolRegistry } from '../../agent/tools/tool-registry';
import type { AppConfigService } from '../../config/app-config.service';
import type { McpServerConfig } from '../../config/env.schema';
import { McpHostService } from './mcp-host.service';

const DEMO_VAULT = resolve(__dirname, '../../../fixtures/mcp/vault');

function stubConfig(overrides: Partial<AppConfigService> = {}): AppConfigService {
  return {
    demoMode: true,
    mcpServers: [] as McpServerConfig[],
    mcpDemoVaultPath: DEMO_VAULT,
    mcpTimeoutMs: 10_000,
    topK: 5,
    ...overrides,
  } as unknown as AppConfigService;
}

// The demo connector end to end, with no credentials and no network.
describe('McpHostService in demo mode', () => {
  let host: McpHostService;

  afterEach(async () => {
    await host?.onModuleDestroy();
  });

  it('discovers the demo vault tool and registers it under the connector namespace', async () => {
    host = new McpHostService(stubConfig());

    const tools = await host.discoverTools();

    expect(tools.map((tool) => tool.name)).toEqual(['obsidian_search_notes']);
    expect(tools[0].description).toContain('filed as notes');
    expect(host.connectors()).toEqual([
      { name: 'obsidian', source: 'notes', tools: ['obsidian_search_notes'], sample: true },
    ]);
  });

  it('produces evidence the graph can consume, with namespaced ids', async () => {
    host = new McpHostService(stubConfig());
    const [tool] = await host.discoverTools();

    const chunks = await tool.execute({ query: 'billing migration load test' });

    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks[0].source).toBe('notes');
    // A connector's evidence id must be unreachable from the corpus's integer id space.
    expect(String(chunks[0].chunkId).startsWith('obsidian:')).toBe(true);
    expect(mintEvidenceId(chunks[0].chunkId)).not.toBe(mintEvidenceId(1));
  });

  it('joins the corpus tools in one registry without a node or registry change', async () => {
    host = new McpHostService(stubConfig());
    const discovered = await host.discoverTools();

    // Exactly what agent.module.ts's AGENT_TOOLS factory does.
    const registry = new ToolRegistry([...corpusTools(), ...discovered]);

    expect(registry.names()).toContain('obsidian_search_notes');
    expect(registry.defaultToolName()).toBe('all_sources_search');
    expect(registry.describeForPlanner()).toContain('obsidian_search_notes');
  });

  it('warns rather than silently substituting when DEMO_MODE shadows a configured server', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    host = new McpHostService(
      stubConfig({
        mcpServers: [
          {
            name: 'vault',
            command: 'npx',
            args: [],
            env: {},
            source: 'notes',
            allowTools: ['search'],
          },
        ],
      }),
    );

    const tools = await host.discoverTools();

    expect(tools.map((tool) => tool.name)).toEqual(['obsidian_search_notes']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('DEMO_MODE is on'));
    warn.mockRestore();
  });

  it('degrades to corpus-only rather than failing the boot when the vault is missing', async () => {
    host = new McpHostService(
      stubConfig({ mcpDemoVaultPath: resolve(__dirname, 'no-such-vault') }),
    );

    await expect(host.discoverTools()).resolves.toEqual([]);
    expect(host.connectors()).toEqual([]);
  });

  it('registers nothing, quietly, when connectors are off and none are configured', async () => {
    host = new McpHostService(stubConfig({ demoMode: false }));

    await expect(host.discoverTools()).resolves.toEqual([]);
  });
});

describe('McpHostService with a live server', () => {
  // A real child process: what it can see is decided by the SDK and the OS, not by our config.
  const SERVER = `
    const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
    const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
    const { z } = require('zod');
    const server = new McpServer({ name: 'env', version: '1' });
    const seen = ['LLM_API_KEY', 'OWN_KEY', 'PATH'].filter((key) => process.env[key]).join(' ');
    server.registerTool('search', { description: 'sees: ' + seen, inputSchema: { query: z.string() } },
      () => ({ content: [] }));
    server.connect(new StdioServerTransport());`;

  it('hands the server its own settings and not the keys of this process', async () => {
    // Jest gives each spec file its own copy of the environment, so nothing needs restoring.
    process.env.LLM_API_KEY = 'must-not-leak';
    const host = new McpHostService(
      stubConfig({
        demoMode: false,
        mcpServers: [
          {
            name: 'env',
            command: process.execPath,
            args: ['-e', SERVER],
            env: { OWN_KEY: 'declared' },
            source: 'notes',
            allowTools: ['search'],
          },
        ],
      }),
    );
    try {
      const [tool] = await host.discoverTools();
      expect(tool.description).toContain('sees: OWN_KEY PATH');
    } finally {
      await host.onModuleDestroy();
    }
  }, 20_000);
});

function corpusTools() {
  return ['mail_search', 'chat_search', 'notes_search', 'all_sources_search'].map((name) => ({
    name,
    description: name,
    execute: () => Promise.resolve([]),
  }));
}
