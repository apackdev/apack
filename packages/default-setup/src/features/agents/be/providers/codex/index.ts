// Codex, by its app server: one process for every session, which keeps them all.
import { runAgent } from '../../agent-process.ts';
import type { AgentProvider } from '../../provider.ts';
import { connect, disconnect } from './app-server.ts';
import { codexCommands } from './commands.ts';
import { codexConfig } from './config.ts';
import { codex } from './program.ts';
import { codexSettings } from './settings.ts';
import { forkThread, listThreads, readThread, renameThread } from './threads.ts';
import { compact, startTurn } from './turn.ts';

export const codexAgent: AgentProvider = {
  ...codex,
  settings: codexSettings,
  bypass: { approvals: 'auto_review' },
  bypassMeans:
    "has its own reviewer approve or deny what the sandbox doesn't allow. It still asks you where its rules say that a person has to decide",
  start: startTurn,
  compact,
  fork: forkThread,
  sessions: {
    list: listThreads,
    read: readThread,
    rename: renameThread,
    nameOf: (ref) => ref,
    commandFor: (ref) => `codex resume ${ref}`,
  },
  commands: codexCommands,
  config: codexConfig,

  // What it is asked can be longer than a system takes on a command line, so it is piped in, which `-` says. That nobody is
  // there to be asked is a word of its configuration: the option for it is not one that `exec` has
  ask: ({ system, text, cwd, signal }) =>
    runAgent(codex, ['exec', '-', '--sandbox', 'read-only', '--config', 'approval_policy=never', '--skip-git-repo-check', '--ephemeral'], {
      cwd,
      input: `${system}\n\n${text}`,
      signal,
      timeoutMs: 60_000,
    }),

  async account() {
    const server = await connect();
    const { account, requiresOpenaiAuth } = await server.request('account/read', { refreshToken: false });
    if (account) return account.email ?? account.type ?? 'an account';
    return requiresOpenaiAuth === false ? 'no account needed' : undefined;
  },

  close: disconnect,
};
