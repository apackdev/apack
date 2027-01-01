// Claude Code, by its command line: a process for each turn, which goes on with a session it keeps in a file.
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { runAgent } from '../../agent-process.ts';
import type { AgentProvider, SessionAt, SessionLeft } from '../../provider.ts';
import type { SessionCut } from '../../types.ts';
import { claudeCommands } from './commands.ts';
import { claudeConfig } from './config.ts';
import { windowIn } from './context.ts';
import { skillsIn } from './inventory.ts';
import { namedIn, namedInAdded } from './named.ts';
import { claude, claudeEnv, NO_HOOKS, sourcesFor, USER_ALONE } from './program.ts';
import { copyOf, idOf, resuming } from './session-ref.ts';
import { listSessions, loadedOf, readSession, renameSession } from './sessions.ts';
import { BYPASS, claudeSettings } from './settings.ts';
import { converse, startTurn } from './turn.ts';

const bypass = { permissionMode: BYPASS };

/** What it says of a message that it was told and no longer reads, for it stands before a summary of the session */
const NOT_READ = 'is not a user message in this session';

export const claudeCode: AgentProvider = {
  ...claude,
  settings: claudeSettings,
  bypass,
  bypassMeans:
    'does nearly everything without asking. It still asks before a command that could remove your home folder or the whole disk, and where your own permission rules say so',
  towardsGoal: bypass,
  namedIn,
  namedInAdded,
  doesWithout: 'leaves out the instructions, skills and permission rules there too',
  start: startTurn,
  compact: ({ words, ...session }, sink) =>
    converse({ ...session, plan: true }, sink, {
      opening: { args: [...sourcesFor(session), ...resuming(session.ref)], content: `/compact ${words ?? ''}`.trim() },
    }),

  // It makes the copy as it takes the next turn
  fork: cutTo,

  async rewindFiles({ ref, cwd, trustsRepository }, turnRef) {
    const [message] = turnRef.split('/');
    if (!message) throw new Error("Claude Code didn't give this message an ID");
    const args = ['-p', '--resume', idOf(ref), '--rewind-files', message, ...sourcesFor({ trustsRepository }), ...NO_HOOKS];
    try {
      await runAgent(claude, args, { cwd, env: claudeEnv });
    } catch (error) {
      if (!errorMessage(error).includes(NOT_READ)) throw error;
      throw new Error("Claude Code no longer has this message in its session, as after /compact, so it can't go back to it.", {
        cause: error,
      });
    }
  },

  sessions: {
    list: listSessions,
    read: (ref) => readSession(idOf(ref)),
    rename: (ref, title) => renameSession(idOf(ref), title),
    nameOf: idOf,
    commandFor: (ref) => `claude --resume ${idOf(ref)}`,
  },

  async readWindow({ ref, cwd, trustsRepository }, signal) {
    const once = ['--no-session-persistence', '--max-turns', '1', '--permission-mode', 'plan'];
    const args = ['-p', '/context', ...resuming(ref), ...once, ...sourcesFor({ trustsRepository }), ...NO_HOOKS];
    return windowIn(await runAgent(claude, args, { cwd, signal, env: claudeEnv, timeoutMs: 60_000 }));
  },

  skillsIn,
  commands: claudeCommands,
  config: claudeConfig,

  // What it is asked can be longer than a system takes on a command line, so it is piped in. Where it has no answer it prints
  // why in the place of one
  ask({ system, text, cwd, signal }) {
    const once = ['--tools', '', '--no-session-persistence', ...USER_ALONE, ...NO_HOOKS];
    const args = ['-p', 'Here is what you are given:', '--system-prompt', system, ...once];
    return runAgent(claude, args, { cwd, input: text, signal, env: claudeEnv, timeoutMs: 60_000, whyIn: (printed) => printed });
  },

  async account() {
    const status = JSON.parse(await runAgent(claude, ['auth', 'status', '--json'], { saysNoWith: 1 })) as AuthStatus;
    return status.loggedIn ? (status.email ?? status.authMethod.replaceAll('_', ' ')) : undefined;
  },
};

/** What the CLI says of who is signed in to it, as far as it is read here */
interface AuthStatus {
  loggedIn: boolean;
  /** Where it is with an account */
  email?: string;
  /** Such as `claude.ai`, or `api_key_helper` where a program of the user's gives it a key */
  authMethod: string;
}

/**
 * The session up to the last reply before the first turn that goes, so with what was said in it elsewhere until then, as in a
 * terminal; and where it has none of those that go, up to the last reply that is kept. It can be cut at a reply alone: what the
 * user said after that is lost to it, and so is all of it where it no longer has one. The reply is named, for the session itself
 * may have gone on when the copy is made
 */
async function cutTo({ ref, cwd }: SessionAt, { kept, dropped }: SessionCut): Promise<SessionLeft | undefined> {
  const loaded = await loadedOf({ ref: idOf(ref), cwd });
  const places = new Map(loaded.map(({ uuid }, index) => [uuid, index]));
  /** Where some turns have their messages (0), or their replies (1), of those that are there */
  const placesOf = (turns: string[], part: 0 | 1) => turns.flatMap((turn) => places.get(turn.split('/')[part]) ?? []);

  const firstToGo = Math.min(...placesOf(dropped, 0));
  const replyBefore = Number.isFinite(firstToGo) ? loaded.findLastIndex(({ isReply }, index) => isReply && index < firstToGo) : -1;
  const last = Math.max(replyBefore, ...placesOf(kept, 1));
  if (last < 0) return undefined;
  const isIn = (turn: string) => [...placesOf([turn], 0), ...placesOf([turn], 1)].some((place) => place <= last);
  return { ref: copyOf(ref, loaded[last].uuid), kept: kept.slice(0, kept.findLastIndex(isIn) + 1) };
}
