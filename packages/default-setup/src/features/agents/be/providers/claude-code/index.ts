// Claude Code, by its command line: a process for each turn, which goes on with a session it keeps in a file.
import { runAgent } from '../../agent-process.ts';
import type { AgentProvider, SessionAt, SessionLeft } from '../../provider.ts';
import type { SessionCut } from '../../types.ts';
import { windowIn } from './context.ts';
import { claude, claudeEnv } from './program.ts';
import { copyOf, idOf, resuming } from './session-ref.ts';
import { hasReply, listSessions, readSession, renameSession } from './sessions.ts';
import { claudeSettings } from './settings.ts';
import { converse, startTurn } from './turn.ts';

const bypass = { permissionMode: 'bypassPermissions' };

export const claudeCode: AgentProvider = {
  ...claude,
  settings: claudeSettings,
  bypass,
  towardsGoal: bypass,
  start: startTurn,
  compact: ({ words, ...session }, sink) =>
    converse({ ...session, plan: true }, sink, {
      opening: { args: ['--permission-mode', 'plan', ...resuming(session.ref)], content: `/compact ${words ?? ''}`.trim() },
    }),

  // Both are a copy, which it makes as it takes the next turn
  fork: cutTo,
  rollBack: cutTo,

  async rewindFiles({ ref, cwd }, turnRef) {
    const [message] = turnRef.split('/');
    if (!message) throw new Error('Claude Code never said what it calls this message');
    const said = await runAgent(claude, ['-p', '--resume', idOf(ref), '--rewind-files', message], { cwd, env: claudeEnv });
    // Where it does not find the session it ends all the same, and says nothing
    if (!said.includes('Files rewound to state at message')) throw new Error('Claude Code kept no copy of the files as they were then');
  },

  sessions: {
    list: listSessions,
    read: (ref) => readSession(idOf(ref)),
    rename: (ref, title) => renameSession(idOf(ref), title),
  },

  async readWindow({ ref, cwd }, signal) {
    const args = ['-p', '/context', ...resuming(ref), '--no-session-persistence', '--max-turns', '1', '--permission-mode', 'plan'];
    return windowIn(await runAgent(claude, args, { cwd, signal, env: claudeEnv, timeoutMs: 60_000 }));
  },

  ask: ({ system, text, cwd, signal }) =>
    runAgent(claude, ['-p', text, '--system-prompt', system], { cwd, signal, env: claudeEnv, timeoutMs: 60_000 }),

  async signedIn() {
    const { authenticated, loggedIn } = JSON.parse(await runAgent(claude, ['auth', 'status', '--json'])) as Record<string, unknown>;
    return authenticated === true || loggedIn === true;
  },
};

/**
 * The session up to the last reply that is kept, where it still has that: it can be cut at a reply alone, so what the
 * user said after that is lost to it. By name, for the session itself may have gone on when the copy is made
 */
async function cutTo({ ref, cwd }: SessionAt, { kept }: SessionCut): Promise<SessionLeft | undefined> {
  const replies = kept.map((turn) => turn.split('/')[1]);
  const last = replies.findLastIndex(Boolean);
  if (last < 0 || !(await hasReply({ ref: idOf(ref), cwd }, replies[last]))) return undefined;
  return { ref: copyOf(ref, replies[last]), kept: kept.slice(0, last + 1) };
}
