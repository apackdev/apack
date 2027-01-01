// What the user may type for Codex alone: what its app server lists.
import { listOf } from '../../lists.ts';
import type { AgentCommand } from '../../provider.ts';
import { connect } from './app-server.ts';

/** The most it lists at once */
const LIMIT = 100;

export const codexCommands: Readonly<Record<string, AgentCommand>> = {
  models: {
    description: 'List available models',
    usage: '[--hidden]',
    async run(words) {
      const server = await connect();
      const includeHidden = words.includes('hidden') || words.includes('--hidden');
      const { data } = await server.request('model/list', { limit: LIMIT, includeHidden });
      return listOf(
        data.map(({ id, displayName, isDefault, hidden }) => {
          const notes = [isDefault && 'default', hidden && 'hidden'].filter(Boolean);
          return `\`${id}\`${displayName && displayName !== id ? ` ${displayName}` : ''}${notes.length > 0 ? ` (${notes.join(', ')})` : ''}`;
        }),
        'No models found.',
      );
    },
  },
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
