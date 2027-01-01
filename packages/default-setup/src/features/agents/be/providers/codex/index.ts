// Codex, by its app server: one process for every session, which keeps them all.
import type { AgentProvider } from '../../provider.ts';
import { connect, disconnect } from './app-server.ts';
import { codexCommands } from './commands.ts';
import { codexConfig } from './config.ts';
import { askExec } from './exec.ts';
import { modelsIn } from './models.ts';
import { namedIn } from './named.ts';
import { codex } from './program.ts';
import { codexModes, codexSettings } from './settings.ts';
import { skillsIn } from './skills.ts';
import { forkThread, listThreads, readThread, renameThread } from './threads.ts';
import { compact, startTurn } from './turn.ts';

export const codexAgent: AgentProvider = {
  ...codex,
  settings: codexSettings,
  atOnce: ['approvals'],
  modes: codexModes,
  endsWithPlan: true,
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
  modelsIn,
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
