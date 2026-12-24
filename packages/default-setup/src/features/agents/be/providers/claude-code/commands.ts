// What the user may type for Claude Code alone: what its terminal lists, read from where it keeps it, and the commands of
// the CLI that print something.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { runAgent } from '../../agent-process.ts';
import type { AgentCommand } from '../../provider.ts';
import { claude, claudeEnv, configFolder } from './program.ts';

/** Runs a command of the CLI with what the user typed after it, and answers what it prints */
const printed = (command: string, ...unlessGiven: string[]): AgentCommand['run'] => {
  return async (words, { cwd }) => {
    const args = [command, ...(words.length > 0 ? words : unlessGiven)];
    const text = await runAgent(claude, args, { cwd, env: claudeEnv, timeoutMs: 60_000 });
    return text ? `\`\`\`text\n${text}\n\`\`\`` : 'The command printed nothing.';
  };
};

export const claudeCommands: Readonly<Record<string, AgentCommand>> = {
  memory: {
    description: 'List memory files',
    async run(_words, { cwd }) {
      const files = [
        ...inFolder(configFolder(), 'user', ['CLAUDE.md']),
        ...inFolder(path.join(configFolder(), 'rules'), 'user'),
        ...(cwd ? [...inFolder(cwd, 'project', ['CLAUDE.md']), ...inFolder(cwd, 'local', ['CLAUDE.local.md'])] : []),
        ...(cwd ? inFolder(path.join(cwd, '.claude', 'rules'), 'project') : []),
      ];
      return files.length > 0 ? files.map(({ file, scope }) => `- \`${file}\` (${scope})`).join('\n') : 'No memory files found.';
    },
  },
  skills: {
    description: 'List skills and custom commands',
    async run(_words, { cwd }) {
      const roots = [{ root: configFolder(), scope: 'user' }, ...(cwd ? [{ root: path.join(cwd, '.claude'), scope: 'project' }] : [])];
      const skills = roots.flatMap(({ root, scope }) => [
        ...namesIn(path.join(root, 'skills'))
          .filter((name) => fs.existsSync(path.join(root, 'skills', name, 'SKILL.md')))
          .map((name) => ({ name, scope })),
        ...inFolder(path.join(root, 'commands'), scope).map(({ file }) => ({ name: path.basename(file, '.md'), scope })),
      ]);
      return skills.length > 0
        ? skills.map(({ name, scope }) => `- \`/${name}\` (${scope})`).join('\n')
        : 'No skills or custom commands found.';
    },
  },
  doctor: { description: "Check the agent's installation", run: printed('doctor') },
  mcp: { description: 'List or change MCP servers', usage: '[list | add … | remove …]', run: printed('mcp', 'list') },
  agents: { description: 'List configured agents', run: printed('agents') },
};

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
