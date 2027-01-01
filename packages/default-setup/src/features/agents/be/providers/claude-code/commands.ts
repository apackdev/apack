// What the user may type for the app to do with Claude Code alone: what its terminal lists, as it says it or read from where it
// keeps it, and the commands of the CLI that print something.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { runAgent } from '../../agent-process.ts';
import { lineOf, listOf } from '../../lists.ts';
import type { AgentCommand, SessionFolder } from '../../provider.ts';
import { inventoryIn, leftOut } from './inventory.ts';
import { claude, claudeEnv, configFolder, sourcesFor } from './program.ts';

/** Runs a command of the CLI, and answers what it prints */
async function printed(args: string[], folder: SessionFolder | undefined, signal: AbortSignal): Promise<string> {
  const text = await runAgent(claude, args, { cwd: folder?.cwd, signal, env: claudeEnv, timeoutMs: 60_000 });
  return text ? `\`\`\`text\n${text}\n\`\`\`` : 'The command printed nothing.';
}

export const claudeCommands: Readonly<Record<string, AgentCommand>> = {
  memory: {
    description: 'List memory files',
    async run(_words, folder) {
      const files = [
        ...inFolder(configFolder(), 'user', ['CLAUDE.md']),
        ...inFolder(path.join(configFolder(), 'rules'), 'user'),
        ...(folder ? memoryIn(folder.cwd) : []),
      ];
      return listOf(
        files.map(({ file, scope }) => `\`${file}\` (${scope})`),
        'No memory files found.',
      );
    },
  },
  doctor: {
    description: "Check the agent's installation",
    run: (words, folder, signal) => printed(['doctor', ...words], folder, signal),
  },
  mcp: {
    description: 'List or change MCP servers',
    usage: '[list | add … | remove …]',
    /** To say how a server is, it starts that: one of a folder's too, where its user once trusted the folder in a terminal */
    async run(words, folder, signal) {
      const does = words.length > 0 ? words : ['list'];
      const text = await printed([...sourcesFor(folder ?? { trustsRepository: false }), 'mcp', ...does], folder, signal);
      return [text, ...(does[0] === 'list' ? [leftOut(folder)] : [])].filter(Boolean).join('\n\n');
    },
  },
  agents: {
    description: 'List the agents it can have do something',
    async run(_words, folder, signal) {
      const { inventory } = await inventoryIn(folder, signal);
      const lines = inventory.agents.map(({ name, description }) => lineOf(name, description));
      return listOf(lines, 'No agents found.', leftOut(folder));
    },
  },
};

const memoryIn = (cwd: string) => [
  ...inFolder(cwd, 'project', ['CLAUDE.md']),
  ...inFolder(cwd, 'local', ['CLAUDE.local.md']),
  ...inFolder(path.join(cwd, '.claude', 'rules'), 'project'),
];

/** The Markdown files of a folder, or those of `names` it has */
function inFolder(folder: string, scope: string, names = namesIn(folder)): Array<{ file: string; scope: string }> {
  return names
    .map((name) => path.join(folder, name))
    .filter((file) => file.endsWith('.md') && fs.existsSync(file))
    .map((file) => ({ file, scope }));
}

function namesIn(folder: string): string[] {
  try {
    return fs.readdirSync(folder).sort();
  } catch {
    return [];
  }
}
