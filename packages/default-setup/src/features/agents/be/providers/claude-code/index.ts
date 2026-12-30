// Claude Code, by its command line: a process for each turn, which goes on with a session it keeps in a file.
import { runAgent } from '../../agent-process.ts';
import type { AgentProvider, SessionAt, SessionLeft } from '../../provider.ts';
import type { SessionCut } from '../../types.ts';
import { claudeCommands } from './commands.ts';
import { claudeConfig } from './config.ts';
import { windowIn } from './context.ts';
import { claude, claudeEnv } from './program.ts';
import { copyOf, idOf, resuming } from './session-ref.ts';
import { hasReply, listSessions, readSession, renameSession } from './sessions.ts';
import { BYPASS, claudeSettings } from './settings.ts';
import { converse, startTurn } from './turn.ts';

const bypass = { permissionMode: BYPASS };

export const claudeCode: AgentProvider = {
  ...claude,
  settings: claudeSettings,
  bypass,
  bypassMeans:
    'does nearly everything without asking. It still asks before a command that could remove your home folder or the whole disk, and where your own permission rules say so',
  towardsGoal: bypass,
  start: startTurn,
  compact: ({ words, ...session }, sink) =>
    converse({ ...session, plan: true }, sink, {
      opening: { args: resuming(session.ref), content: `/compact ${words ?? ''}`.trim() },
    }),

  // Both are a copy, which it makes as it takes the next turn
  fork: cutTo,
  rollBack: cutTo,

  async rewindFiles({ ref, cwd }, turnRef) {
    const [message] = turnRef.split('/');
    if (!message) throw new Error("Claude Code didn't give this message an ID");
    const said = await runAgent(claude, ['-p', '--resume', idOf(ref), '--rewind-files', message], { cwd, env: claudeEnv });
    // Where it does not find the session it ends all the same, and says nothing
    if (!said.includes('Files rewound to state at message'))
      throw new Error('Claude Code has no copy of the files from before this message');
  },

  sessions: {
    list: listSessions,
    read: (ref) => readSession(idOf(ref)),
    rename: (ref, title) => renameSession(idOf(ref), title),
    nameOf: idOf,
    commandFor: (ref) => `claude --resume ${idOf(ref)}`,
  },

  async readWindow({ ref, cwd }, signal) {
    const args = ['-p', '/context', ...resuming(ref), '--no-session-persistence', '--max-turns', '1', '--permission-mode', 'plan'];
    return windowIn(await runAgent(claude, args, { cwd, signal, env: claudeEnv, timeoutMs: 60_000 }));
  },

  commands: claudeCommands,
  config: claudeConfig,

  // What it is asked can be longer than a system takes on a command line, so it is piped in
  ask({ system, text, cwd, signal }) {
    const args = ['-p', 'Here is what you are given:', '--system-prompt', system, '--tools', '', '--no-session-persistence'];
    return runAgent(claude, args, { cwd, input: text, signal, env: claudeEnv, timeoutMs: 60_000 });
  },

  async account() {
    const status = JSON.parse(await runAgent(claude, ['auth', 'status', '--json'], { saysNoWith: 1 })) as AuthStatus;
    return status.loggedIn === true || status.authenticated === true ? (status.email ?? status.authMethod ?? 'an account') : undefined;
  },
};

/** What the CLI says of who is signed in to it, as far as it is read here */
interface AuthStatus {
  loggedIn?: boolean;
  /** What it says in place of that where it is given a key */
  authenticated?: boolean;
  email?: string;
  authMethod?: string;
}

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
