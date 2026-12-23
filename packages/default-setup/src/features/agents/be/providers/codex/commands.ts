// What the user may type for Codex alone: what its app server lists.
import type { AgentCommand } from '../../provider.ts';
import { connect } from './app-server.ts';

/** The most it lists at once */
const LIMIT = 100;

const listOf = (lines: string[], none: string) => (lines.length > 0 ? lines.map((line) => `- ${line}`).join('\n') : none);

/** Whether the user typed it, as a flag or as a word */
const asked = (words: string[], flag: string) => words.includes(flag) || words.includes(`--${flag}`);

export const codexCommands: Readonly<Record<string, AgentCommand>> = {
  models: {
    description: 'List the models it can run on',
    usage: '[--hidden]',
    async run(words) {
      const server = await connect();
      const { data } = await server.request('model/list', { limit: LIMIT, includeHidden: asked(words, 'hidden') });
      return listOf(
        data.map(({ id, displayName, isDefault, hidden }) => {
          const notes = [isDefault && 'its own choice', hidden && 'hidden'].filter(Boolean);
          return `\`${id}\`${displayName && displayName !== id ? ` ${displayName}` : ''}${notes.length > 0 ? ` (${notes.join(', ')})` : ''}`;
        }),
        'It lists no models.',
      );
    },
  },
  skills: {
    description: 'List the skills it knows',
    usage: '[--reload]',
    async run(words, { cwd }) {
      const server = await connect();
      const { data } = await server.request('skills/list', { ...(cwd && { cwds: [cwd] }), forceReload: asked(words, 'reload') });
      const skills = data.flatMap((found) => found.skills ?? []);
      return listOf(
        skills.map(({ name, path }) => `\`${name}\`${path ? ` ${path}` : ''}`),
        'It has no skills here.',
      );
    },
  },
  mcp: {
    description: 'List its MCP servers',
    async run() {
      const server = await connect();
      const { data } = await server.request('mcpServerStatus/list', { limit: LIMIT, detail: 'toolsAndAuthOnly' });
      return listOf(
        data.map(
          ({ name, tools = {}, authStatus = 'unknown' }) => `\`${name}\`: ${Object.keys(tools).length} tools, sign-in: ${authStatus}`,
        ),
        'It has no MCP servers.',
      );
    },
  },
};
