// What the user may type for Codex alone: what its app server lists.
import { listOf } from '../../lists.ts';
import type { AgentCommand } from '../../provider.ts';
import { connect } from './app-server.ts';

/** The most it lists at once */
const LIMIT = 100;

export const codexCommands: Readonly<Record<string, AgentCommand>> = {
  mcp: {
    description: 'List MCP servers',
    async run() {
      const server = await connect();
      const { data } = await server.request('mcpServerStatus/list', { limit: LIMIT, detail: 'toolsAndAuthOnly' });
      return listOf(
        data.map(
          ({ name, tools = {}, authStatus = 'unknown' }) => `\`${name}\`: ${Object.keys(tools).length} tools, sign-in: ${authStatus}`,
        ),
        'No MCP servers found.',
      );
    },
  },
};
