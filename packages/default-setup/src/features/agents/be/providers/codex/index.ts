// Codex, by its app server: one process for every session, which keeps them all.
import type { AgentProvider } from '../../provider.ts';
import { connect, disconnect } from './app-server.ts';
import { codexCommands } from './commands.ts';
import { codexConfig } from './config.ts';
import { askExec } from './exec.ts';
import { namedIn } from './named.ts';
import { codex } from './program.ts';
import { codexSettings } from './settings.ts';
import { skillsIn } from './skills.ts';
import { forkThread, listThreads, readThread, renameThread } from './threads.ts';
import { compact, startTurn } from './turn.ts';

export const codexAgent: AgentProvider = {
  ...codex,
  settings: codexSettings,
  bypass: { approvals: 'auto_review' },
  bypassMeans:
    "has its own reviewer approve or deny what the sandbox doesn't allow. It still asks you where its rules say that a person has to decide",
  namedIn,
  doesWithout: 'leaves out the instructions and rules there too',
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
  skillsIn,
  commands: codexCommands,
  config: codexConfig,
  ask: askExec,

  async account() {
    const server = await connect();
    const { account, requiresOpenaiAuth } = await server.request('account/read', { refreshToken: false });
    if (account) return account.email ?? account.type ?? 'an account';
    return requiresOpenaiAuth === false ? 'no account needed' : undefined;
  },

  close: disconnect,
};
