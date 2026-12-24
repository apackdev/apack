// The slash commands there are: those every agent has, here, and an agent's own, which its provider has. What carries one
// out is `slash.ts`.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { transact, write } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { cliService } from '#features/code/be/services/cli.ts';
import { realPathOf } from '#features/code/be/utils/real-path.ts';
import { pullRequestAsMarkdown, pullRequestNamed } from '#features/pullRequests/be/as-markdown.ts';
import { chatCommands, threadCommands, threadQueries } from '#features/threads/be/repository/index.ts';
import type { BlockConfig } from '#features/threads/be/types.ts';
import { runAgent } from './agent-process.ts';
import { changeSettings, topicFrom, workFrom } from './agents.ts';
import { fork } from './fork.ts';
import { sayGoal } from './goal-command.ts';
import { importSessions } from './import.ts';
import type { AgentCommand, AgentProvider, SessionSummary } from './provider.ts';
import { providerOf } from './providers/index.ts';
import { recapOf, titleOf } from './recap.ts';
import { addSession, addTurn, changeSession, sessionById, turnsOf } from './repository.ts';
import { inputOf } from './session-settings.ts';
import { findNamed, isUnused, startThreadWith, takeOver, threadsBySession } from './sessions.ts';
import { settingsOf } from './settings-schema.ts';
import { assertFree, takeNext } from './turn.ts';
import type { AgentSession } from '../entities.ts';

/** Where a command is said, and what it may say and show meanwhile */
export interface CommandPlace {
  thread: IdOf;
  /** The thread's session with the agent it is said to */
  session: IdOf;
  /** Says what is being done, in the place of the answer: for a command that takes a while */
  meanwhile(text: string): void;
  /** Shows whoever said it another thread */
  show(thread: IdOf): void;
  /** Aborts once nobody waits for it any more */
  signal: AbortSignal;
}

/** What is said of a command: Markdown, and blocks below it */
export type CommandAnswer = string | { text: string; blocks: BlockConfig[] };

export interface SlashCommand {
  description: string;
  /** What may follow its name */
  usage?: string;
  /** Does it. One whose work can be seen says nothing of it */
  run(text: string, place: CommandPlace): CommandAnswer | void | Promise<CommandAnswer | void>;
}

/** What followed a command's name is nothing it takes */
export class NotItsUsage extends Error {}

/** A command has nobody to refuse: why it was not done is what it says */
const saying = { refuse: (_kind: string, message: string) => new Error(message) };

/** Every command an agent has, by name */
export function commandsOf(agent: AgentProvider): Readonly<Record<string, SlashCommand>> {
  const own = Object.entries(agent.commands).map(([name, command]) => [name, asSlashCommand(agent, command)]);
  return { ...everyAgents, ...Object.fromEntries(own) };
}

const asSlashCommand = (agent: AgentProvider, { description, usage, run }: AgentCommand): SlashCommand => ({
  description,
  usage,
  run(text, { session, meanwhile }) {
    meanwhile(`Asking ${agent.name}…`);
    return run(wordsIn(text), { cwd: folderOf(sessionById(session)!) });
  },
});

const everyAgents: Readonly<Record<string, SlashCommand>> = {
  'status': {
    description: 'Say which version, account, folder and model it is on',
    async run(_text, { thread, session: id, meanwhile, signal }) {
      const session = sessionById(id)!;
      const agent = providerOf(session.provider);
      meanwhile(`Asking ${agent.name}…`);
      const [version, account] = await Promise.all([
        runAgent(agent, ['--version'], { signal }).catch(errorMessage),
        agent.account().then((who) => who ?? 'nobody is signed in', errorMessage),
      ]);
      const { ref, model, goal, settings } = session;
      return [
        `- Version: ${version}`,
        `- Signed in: ${account}`,
        `- Session: ${ref === undefined ? 'none yet' : `\`${agent.sessions.nameOf(ref)}\``}`,
        `- Folder: ${folderOf(session) ? `\`${folderOf(session)}\`` : 'none yet'}`,
        `- Model: ${settings.model ?? model ?? 'its own choice'}`,
        `- Turns: ${turnsOf(thread).filter((turn) => turn.session === id).length}`,
        ...(goal ? [`- Goal: ${goal.text} (${goal.state})`] : []),
      ].join('\n');
    },
  },

  'model': {
    description: 'Say which model it runs on, or choose another for this thread',
    usage: '[model | default]',
    run(name, { thread, session: id }) {
      const { provider, model, settings } = sessionById(id)!;
      if (!name)
        return settings.model
          ? `It runs on \`${settings.model}\`.`
          : `It runs on its own choice${model ? `, which was \`${model}\`` : ''}.`;
      const chosen = name === 'default' ? null : name;
      changeSettings({ threadId: thread, agent: provider, change: { model: chosen } }, saying);
      return chosen ? `It runs on \`${chosen}\` from its next turn on.` : 'It runs on its own choice from its next turn on.';
    },
  },

  'config': {
    description: 'Read or change its own configuration, which holds wherever you start it',
    usage: 'get <key> | set <key> <value>',
    async run(text, { session: id }) {
      const session = sessionById(id)!;
      const { config } = providerOf(session.provider);
      const [, key] = /^get\s+(\S+)$/.exec(text) ?? [];
      if (key) {
        const value = await config.read(key, folderOf(session));
        return value === undefined ? `\`${key}\` is not set.` : `\`${key}\` is \`${JSON.stringify(value)}\`.`;
      }
      const [, changed, typed] = /^set\s+(\S+)\s+([^]+)$/.exec(text) ?? [];
      if (!changed) throw new NotItsUsage();
      const value = valueTyped(typed);
      await config.write(changed, value);
      return `\`${changed}\` is \`${JSON.stringify(value)}\` now.`;
    },
  },

  'context': {
    description: 'Show how full the conversation is',
    async run(_text, { session: id, meanwhile, signal }) {
      const session = sessionById(id)!;
      const agent = providerOf(session.provider);
      const { ref } = session;
      if (ref === undefined) return `${agent.name} has no session of this thread yet.`;
      if (agent.readWindow) meanwhile(`Asking ${agent.name}…`);
      const window = agent.readWindow ? await agent.readWindow({ ...inputOf(session), ref }, signal) : session.window;
      if (!window) return `${agent.name} does not say how full its session is.`;
      transact(() => changeSession(id, { window }));
      return { text: '', blocks: [{ type: 'context-usage', props: { window, model: session.model } }] };
    },
  },

  'compact': {
    description: 'Have it shorten the conversation to a summary',
    usage: '[what to keep]',
    run(words, { thread, session }) {
      if (sessionById(session)!.ref === undefined) return 'There is nothing to compact yet.';
      assertFree(thread);
      transact(() => {
        addTurn({ thread, session, state: 'queued', requests: [], compacts: true, ...(words && { text: words }) });
        takeNext(thread);
      });
    },
  },

  'fork': {
    description: 'Go on from the last answer in a thread of its own',
    run(_text, { thread, show }) {
      const last = turnsOf(thread).findLast(({ reply, endedAt }) => reply !== undefined && endedAt !== undefined);
      if (!last) return 'There is no answer to go on from yet.';
      const { threadId } = fork({ threadId: thread, messageId: last.reply! }, saying);
      show(threadId);
      return `Goes on in **${topicOf(threadId)}**.`;
    },
  },

  'rename': {
    description: 'Give the thread and its session another name, or one made up from what was said',
    usage: '[name]',
    async run(name, { thread, session: id, meanwhile, signal }) {
      if (!name) meanwhile('Thinking of a name…');
      const topic = name || (await titleOf(thread, signal));
      if (!topic) return 'Nothing was said yet to name it after.';
      transact(() => threadCommands.update(thread, { topic }));
      const { provider, ref } = sessionById(id)!;
      const { sessions } = providerOf(provider);
      if (ref !== undefined) await sessions.rename(sessions.nameOf(ref), topic);
      return `It is called **${topic}** now.`;
    },
  },

  'bypass': {
    description: 'Have it do everything without asking you, or have it ask again',
    run(_text, { thread, session }) {
      const { provider, settings } = sessionById(session)!;
      const { bypass, settings: schema } = providerOf(provider);
      const now = settingsOf(schema, settings);
      const isOn = Object.entries(bypass).every(([setting, value]) => isDeepStrictEqual(now[setting], value));
      const change = isOn ? Object.fromEntries(Object.keys(bypass).map((setting) => [setting, null])) : bypass;
      changeSettings({ threadId: thread, agent: provider, change }, saying);
      return isOn ? 'It asks you again.' : 'It asks for no permission in this thread any more.';
    },
  },

  'goal': {
    description: 'Give it a goal to work towards, turn after turn, until it is there',
    usage: '<goal> | show | pause | resume | clear',
    run: sayGoal,
  },

  'recap': {
    description: 'Sum up the thread for you',
    async run(_text, { thread, meanwhile, signal }) {
      meanwhile('Summing up the thread…');
      return (await recapOf(thread, signal)) ?? 'Nothing was said in this thread yet.';
    },
  },

  'sessions': {
    description: 'List its sessions, or show how one began',
    usage: '[how many | session]',
    async run(text, { session }) {
      const agent = providerOf(sessionById(session)!.provider);
      if (!text || /^\d+$/.test(text)) return listed(agent, await agent.sessions.list({ limit: Number(text) || 50 }));
      const found = await agent.sessions.read(text);
      if (!found) return `${agent.name} has no session \`${text}\`.`;
      const began = found.turns
        .slice(0, 5)
        .flatMap(({ user, reply }) => [`**You**: ${user}`, ...(reply ? [`**${agent.name}**: ${reply}`] : [])]);
      const more = found.turns.length - 5;
      return [`### ${found.title}`, ...began, ...(more > 0 ? [`*${more} more*`] : [])].join('\n\n');
    },
  },

  'resume': {
    description: 'Go on with one of its sessions',
    usage: '[session | title]',
    async run(named, place) {
      const { thread, session: id, show } = place;
      const session = sessionById(id)!;
      const agent = providerOf(session.provider);
      const cwd = folderOf(session);
      if (!named) return listed(agent, await agent.sessions.list({ cwd, limit: 50 }));
      const found = await findNamed(agent, named.replace(/^(["'])(.*)\1$/, '$2'), cwd);
      if (!found) return `${agent.name} has no session \`${named}\`.`;

      const its = threadsBySession(agent).get(found.ref);
      if (its) {
        show(its);
        return its === thread
          ? `It goes on with **${found.title}** already.`
          : `**${found.title}** has a thread already: **${topicOf(its)}**.`;
      }
      const whole = { ...found, cwd: found.cwd ?? cwd };
      if (isUnused(thread)) {
        transact(() => {
          threadCommands.update(thread, { topic: found.title });
          takeOver(id, thread, whole);
        });
        return `It goes on with **${found.title}**.`;
      }
      show(transact(() => startThreadWith(agent, whole, found.title)));
      return `Goes on in **${found.title}**.`;
    },
  },

  'import': {
    description: 'Make a thread of each of its sessions in this folder, or of all of them',
    usage: '[all] [no-limit]',
    async run(text, { session: id, meanwhile, signal }) {
      const words = wordsIn(text);
      if (words.some((word) => word !== 'all' && word !== 'no-limit')) throw new NotItsUsage();
      const session = sessionById(id)!;
      const agent = providerOf(session.provider);
      const cwd = folderOf(session);
      const sessions = await agent.sessions.list({
        ...(!words.includes('all') && { cwd }),
        limit: words.includes('no-limit') ? Infinity : 50,
      });
      const { threads, known, failed } = await importSessions(agent, sessions, {
        signal,
        onFound: (count) => count > 0 && meanwhile(`Importing ${counted(count)}…`),
      });
      if (threads.length + known + failed === 0) return 'There are no sessions to import.';
      return [
        `Imported ${counted(threads.length)}.`,
        ...(known > 0 ? [`${known} have a thread already.`] : []),
        ...(failed > 0 ? [`${failed} could not be read.`] : []),
      ].join(' ');
    },
  },

  'instructions': {
    description: 'Start a thread with instructions, for later',
    usage: '<instructions>',
    run(instructions) {
      if (!instructions) throw new NotItsUsage();
      const topic = topicFrom(instructions);
      const { shortCode } = transact(() => threadCommands.create({ topic, instructions, status: 'Open' }));
      return `Thread created: ${shortCode} — ${topic}`;
    },
  },

  'pr2md': {
    description: 'Keep a pull request with the thread as Markdown, with all that was said of it',
    usage: '[number | address on github.com]',
    async run(text, { thread, session: id, meanwhile }) {
      const named = pullRequestNamed(text);
      if (text && !named) throw new NotItsUsage();
      const folder = folderOf(sessionById(id)!);
      if (!folder) return 'It works in no folder yet.';
      meanwhile('Reading the pull request…');
      const read = await pullRequestAsMarkdown(await realPathOf(folder), named);
      if (read.text === undefined) return `The branch \`${read.branch}\` has no pull request.`;
      const title = `PR #${read.number}: ${read.title}`;
      transact(() => chatCommands.createArtifact({ artifactType: 'markdown', title, content: read.text, threadId: thread }));
      return `**${title}** is in the thread's dashboard.`;
    },
  },

  'add-dir': {
    description: 'Let it use another folder beside the one it works in',
    usage: '<folder> [--remember]',
    async run(text, { session: id }) {
      const session = sessionById(id)!;
      const typed = text.replace(/(^|\s)--remember(?=\s|$)/, '').trim();
      if (!typed) throw new NotItsUsage();
      const folder = folderTyped(typed, folderOf(session));
      transact(() => changeSession(id, { addDirs: [...new Set([...(session.addDirs ?? []), folder])] }));
      if (typed === text) return `It may use \`${folder}\` in this thread, from its next turn on.`;

      const { config } = providerOf(session.provider);
      const known = await config.read(config.folders);
      await config.write(config.folders, [...new Set([...(Array.isArray(known) ? (known as unknown[]) : []), folder])]);
      return `It may use \`${folder}\` in every session from now on.`;
    },
  },

  'set-dir': {
    description: 'Work in another folder',
    usage: '<folder>',
    run(typed, { thread, session: id, show }) {
      if (!typed) throw new NotItsUsage();
      const session = sessionById(id)!;
      const folder = folderTyped(typed, folderOf(session));
      return transact(() => {
        workFrom(folder);
        if (session.ref === undefined && isUnused(thread)) {
          changeSession(id, { cwd: folder });
          return `It works in \`${folder}\`.`;
        }
        // A session stays where it was started
        const { provider, addDirs, settings } = session;
        const { id: other } = threadCommands.create({ topic: `New session in ${path.basename(folder)}`, instructions: '' });
        write(other).setMany({ agent: provider, plan: threadQueries.byId(thread)!.plan });
        addSession({ thread: other, provider, cwd: folder, addDirs, settings });
        show(other);
        return `Goes on in **${topicOf(other)}**.`;
      });
    },
  },
};

// ─── What they share ─────────────────────────────────────────────────────────

const wordsIn = (text: string): string[] => text.split(/\s+/).filter(Boolean);

/** A value as it is typed: JSON where it is that, and the words themselves where it is not */
function valueTyped(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Where a session works, or would if it took a turn now */
const folderOf = ({ cwd }: AgentSession): string | undefined => cwd ?? cliService.workingFolder();

/** A folder as it is typed, which has to be there */
function folderTyped(text: string, from = os.homedir()): string {
  const folder = path.resolve(from, text.replace(/^~(?=\/|$)/, os.homedir()));
  if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`There is no folder \`${folder}\``);
  return folder;
}

const topicOf = (thread: IdOf): string => threadQueries.byId(thread)?.topic ?? '';

const counted = (sessions: number): string => `${sessions} session${sessions === 1 ? '' : 's'}`;

const listed = ({ id: agent }: AgentProvider, sessions: SessionSummary[]): CommandAnswer =>
  sessions.length === 0
    ? 'It has no sessions.'
    : { text: counted(sessions.length), blocks: [{ type: 'session-list', props: { agent, sessions } }] };
