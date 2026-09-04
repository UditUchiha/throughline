import { Inject, Injectable } from '@nestjs/common';
import { AGENT_TOOLS, type AgentTool } from './agent-tool';

/**
 * Name → tool lookup. The planner reads the menu at prompt-build time, so
 * registering a tool never requires editing a node.
 */
@Injectable()
export class ToolRegistry {
  private readonly byName: Map<string, AgentTool>;

  constructor(@Inject(AGENT_TOOLS) tools: AgentTool[]) {
    this.byName = new Map(tools.map((tool) => [tool.name, tool]));

    if (this.byName.size !== tools.length) {
      // MCP tools are discovered at runtime (a server `mail` exposing `search` is
      // `mail_search`), so name the collision.
      const seen = new Set<string>();
      const duplicates = new Set<string>();
      for (const { name } of tools) {
        if (seen.has(name)) duplicates.add(name);
        seen.add(name);
      }
      throw new Error(`Duplicate agent tool name registered: ${[...duplicates].join(', ')}`);
    }
  }

  get(name: string): AgentTool | undefined {
    return this.byName.get(name);
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  names(): string[] {
    return [...this.byName.keys()];
  }

  list(): AgentTool[] {
    return [...this.byName.values()];
  }

  describeForPlanner(): string {
    return this.list()
      .map((tool) => `- ${tool.name}: ${tool.description}`)
      .join('\n');
  }

  /** Used by triage's single retrieval and for any sub-question naming an unknown tool. */
  defaultToolName(): string {
    return this.has('all_sources_search') ? 'all_sources_search' : this.names()[0];
  }
}
