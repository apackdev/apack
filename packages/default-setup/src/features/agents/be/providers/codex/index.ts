// Codex, by its app server: one process for every session, which keeps them all.
import { runAgent } from '../../agent-process.ts';
import type { AgentProvider } from '../../provider.ts';
import { connect, disconnect } from './app-server.ts';
import { codex } from './program.ts';
import { codexSettings } from './settings.ts';
import { forkThread, listThreads, readThread, renameThread, rollBackThread } from './threads.ts';
import { compact, startTurn } from './turn.ts';

export const codexAgent: AgentProvider = {
  ...codex,
  settings: codexSettings,
  bypass: { approvals: 'auto_review' },
  start: startTurn,
  compact,
  fork: forkThread,
  rollBack: rollBackThread,
  sessions: { list: listThreads, read: readThread, rename: renameThread },

  ask: ({ system, text, cwd, signal }) =>
    runAgent(
      codex,
      ['exec', `${system}\n\n${text}`, '--sandbox', 'read-only', '--ask-for-approval', 'never', '--skip-git-repo-check', '--ephemeral'],
      { cwd, signal, timeoutMs: 60_000 },
    ),

  async signedIn() {
    const server = await connect();
    const { account, requiresOpenaiAuth } = await server.request('account/read', { refreshToken: false });
    return !!account || requiresOpenaiAuth === false;
  },

  close: disconnect,
};
