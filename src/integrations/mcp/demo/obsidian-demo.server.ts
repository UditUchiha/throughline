import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import matter from 'gray-matter';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { searchVault, type VaultNote } from './vault-search';

/**
 * A real MCP server, not a stub: reached through the same `Client` as the live
 * path over an in-memory transport, so the demo exercises discovery, argument
 * resolution, validation and result adaptation.
 */
export const DEMO_VAULT_TOOL_NAME = 'search_notes';

/** The planner must tell this apart from `notes_search`: shared notes vs one person's vault. */
const DEMO_VAULT_TOOL_DESCRIPTION =
  "Search the owner's personal Obsidian vault — private working notes, daily notes and " +
  'drafts kept outside the company mail, chat and meeting notes. Best for what one person ' +
  'individually observed, decided or intended to do, and for first-person context that no ' +
  'shared document would record.';

const MAX_RESULTS = 10;

export function createDemoVaultServer(notes: VaultNote[]): McpServer {
  const server = new McpServer({ name: 'throughline-demo-vault', version: '1.0.0' });

  server.registerTool(
    DEMO_VAULT_TOOL_NAME,
    {
      title: 'Search personal notes',
      description: DEMO_VAULT_TOOL_DESCRIPTION,
      inputSchema: {
        query: z.string().describe('Natural-language description of the information sought.'),
        topK: z.number().int().positive().optional().describe('Maximum notes to return.'),
      },
    },
    ({ query, topK }) => {
      const hits = searchVault(notes, query, Math.min(topK ?? 5, MAX_RESULTS));

      return {
        // `structuredContent` carries a real relevance; the text block is for any other MCP client.
        structuredContent: {
          results: hits.map((hit) => ({
            path: hit.path,
            title: hit.title,
            text: hit.text,
            score: hit.score,
          })),
        },
        content: [
          {
            type: 'text' as const,
            text:
              hits.length === 0
                ? 'No matching notes.'
                : hits.map((hit) => `## ${hit.title} (${hit.path})\n${hit.text}`).join('\n\n'),
          },
        ],
      };
    },
  );

  return server;
}

/** Not `src/knowledge/`'s loader: a third-party server knows nothing of corpus frontmatter. */
export function loadVault(vaultPath: string): VaultNote[] {
  return listMarkdown(vaultPath).map((absolutePath) => {
    const raw = readFileSync(absolutePath, 'utf8');
    const parsed = matter(raw);
    const body = parsed.content.trim();
    const path = relative(vaultPath, absolutePath).split(sep).join('/');

    return {
      path,
      title: frontmatterTitle(parsed.data) ?? headingTitle(body) ?? path.replace(/\.md$/, ''),
      text: body,
    };
  });
}

function listMarkdown(directory: string): string[] {
  const found: string[] = [];

  for (const entry of readdirSync(directory)) {
    const absolutePath = join(directory, entry);
    if (statSync(absolutePath).isDirectory()) {
      found.push(...listMarkdown(absolutePath));
    } else if (entry.endsWith('.md')) {
      found.push(absolutePath);
    }
  }

  return found.sort();
}

function frontmatterTitle(data: Record<string, unknown>): string | undefined {
  return typeof data.title === 'string' && data.title.trim() ? data.title.trim() : undefined;
}

function headingTitle(body: string): string | undefined {
  const match = /^#\s+(.+)$/m.exec(body);
  return match?.[1]?.trim();
}
