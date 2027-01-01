// The slash commands that the app does: those there are for every agent, here, and for one alone, which its provider has. What
// carries one out is `slash.ts`, but for those that the chat does itself (`CHAT_COMMANDS`). An agent's own skills and commands are
// no such thing: a message that begins with the name of one goes to the agent, as it was typed.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { transact, update } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { realPathOf } from '#features/code/be/utils/real-path.ts';
import { pullRequestAsMarkdown, pullRequestNamed } from '#features/pullRequests/be/as-markdown.ts';
import { chatCommands, threadCommands, threadQueries } from '#features/threads/be/repository/index.ts';
import type { BlockConfig } from '#features/threads/be/types.ts';
import { CHAT_COMMANDS } from '#features/threads/chat-commands.ts';
import { runAgent } from './agent-process.ts';
import { changeSettings, topicFrom } from './agents.ts';
import { askWindow } from './context-window.ts';
import { workFrom } from './defaults.ts';
import { fork } from './fork.ts';
import { sayGoal } from './goal-command.ts';
import { importSessions } from './import.ts';
import { inShort, lineOf, listOf } from './lists.ts';
import type { AgentCommand, AgentProvider, FoundSkills, SessionSummary } from './provider.ts';
import { providerOf } from './providers/index.ts';
import { recapOf, titleOf } from './recap.ts';
import { addSession, addTurn, changeSession, sessionById, turnsOf } from './repository.ts';
import { folderOf, sessionFolderOf } from './session-input.ts';
import type { SessionMakings } from './session-settings.ts';
import { findNamed, isUnused, startThreadWith, takeOver, threadsBySession } from './sessions.ts';
import { settingsOf } from './settings-schema.ts';
import { forFilesAlone } from './trust.ts';
import { assertFree, takeNext } from './turn.ts';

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
  /** What follows its name is prose, which it gets as the Markdown the chat writes. Any other gets what was typed, sign by sign */
  takesMarkdown?: true;
  /** Does it. One whose work can be seen says nothing of it */
  run(text: string, place: CommandPlace): CommandAnswer | void | Promise<CommandAnswer | void>;
}

/** What followed a command's name is nothing it takes */
export class NotItsUsage extends Error {}

/** A command has nobody to refuse: why it was not done is what it says */
const saying = { refuse: (_kind: string, message: string) => new Error(message) };

/** Every command there is for an agent, by name */
export function commandsOf(agent: AgentProvider): Readonly<Record<string, SlashCommand>> {
  const own = Object.entries(agent.commands).map(([name, command]) => [name, asSlashCommand(agent, command)]);
  return { ...everyAgents, ...Object.fromEntries(own) };
}

const asSlashCommand = (agent: AgentProvider, { description, usage, run }: AgentCommand): SlashCommand => ({
  description,
  usage,
  async run(text, { session, meanwhile, signal }) {
    meanwhile(`Asking ${agent.name}…`);
    return run(wordsIn(text), await sessionFolderOf(sessionById(session)!), signal);
  },
});

/** What a session's agent has of its own (`skillsIn`), but for what the app does by the same name, which can't be called here */
export async function skillsOf(session: SessionMakings, signal: AbortSignal): Promise<FoundSkills> {
  const agent = providerOf(session.provider);
  const { skills, without } = await agent.skillsIn(await sessionFolderOf(session), signal);
  const taken = new Set([...CHAT_COMMANDS, ...Object.keys(commandsOf(agent))]);
  const free = skills.filter(({ name }) => !taken.has(name));
  return { skills: free.map((skill) => ({ ...skill, description: inShort(skill.description) })), without };
}

const everyAgents: Readonly<Record<string, SlashCommand>> = {
  'status': {
    description: "Show the agent's version, account, folder and model",
    async run(_text, { thread, session: id, meanwhile, signal }) {
      const session = sessionById(id)!;
      const agent = providerOf(session.provider);
      meanwhile(`Asking ${agent.name}…`);
      const [version, account] = await Promise.all([
        runAgent(agent, ['--version'], { signal }).catch(errorMessage),
        agent.account().then((who) => who ?? 'not signed in', errorMessage),
      ]);
      const { ref, model, goal, settings } = session;
      return [
        `- Version: ${version}`,
        `- Account: ${account}`,
        `- Session: ${ref === undefined ? 'none yet' : `\`${agent.sessions.nameOf(ref)}\``}`,
        `- Folder: ${folderOf(session) ? `\`${folderOf(session)}\`` : 'none yet'}`,
        `- Model: ${settings.model ?? model ?? 'default'}`,
        `- Turns: ${turnsOf(thread).filter((turn) => turn.session === id).length}`,
        ...(goal ? [`- Goal: ${goal.text} (${goal.state})`] : []),
      ].join('\n');
    },
  },

  'model': {
    description: 'Show or change the model for this thread',
    usage: '[model | default]',
    run(name, { thread, session: id }) {
      const { provider, model, settings } = sessionById(id)!;
      if (!name)
        return settings.model
          ? `The model is \`${settings.model}\`.`
          : `The model is the agent's default${model ? ` (last used: \`${model}\`)` : ''}.`;
      const chosen = name === 'default' ? null : name;
      changeSettings({ threadId: thread, agent: provider, change: { model: chosen } }, saying);
      return `The model is ${chosen ? `\`${chosen}\`` : "the agent's default"} from the next turn on.`;
    },
  },

  'config': {
    description: "Read or change the agent's own settings, which apply outside apack too",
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
      return `\`${changed}\` is now \`${JSON.stringify(value)}\`.`;
    },
  },

  'context': {
    description: 'Show how full the context window is',
    async run(_text, { session: id, meanwhile, signal }) {
      const session = sessionById(id)!;
      const agent = providerOf(session.provider);
      if (session.ref === undefined) return `${agent.name} has no session in this thread yet.`;
      if (agent.readWindow) meanwhile(`Asking ${agent.name}…`);
      const window = await askWindow(id, agent, signal, (now) => transact(() => changeSession(id, { window: now })));
      if (!window) return `${agent.name} doesn't say how full its context window is.`;
      return { text: '', blocks: [{ type: 'context-usage', props: { window, model: session.model } }] };
    },
  },

  'compact': {
    description: 'Shorten the conversation to a summary, to free up context',
    usage: '[what to keep]',
    takesMarkdown: true,
    run(words, { thread, session }) {
      if (sessionById(session)!.ref === undefined) return "There's nothing to compact yet.";
      assertFree(thread);
      transact(() => {
        addTurn({ thread, session, state: 'queued', requests: [], compacts: true, ...(words && { text: words }) });
        takeNext(thread);
      });
    },
  },

  'fork': {
    description: 'Continue from the last reply in a new thread',
    run(_text, { thread, show }) {
      const last = turnsOf(thread).findLast(({ reply, endedAt }) => reply !== undefined && endedAt !== undefined);
      if (!last) return "There's no reply to continue from yet.";
      const { threadId } = fork({ threadId: thread, messageId: last.reply! }, saying);
      show(threadId);
      return `Continues in **${topicOf(threadId)}**.`;
    },
  },

  'rename': {
    description: 'Rename the thread and its session, or generate a name',
    usage: '[name]',
    async run(name, { thread, session: id, meanwhile, signal }) {
      if (!name) meanwhile('Thinking of a name…');
      const topic = name || (await titleOf(thread, signal));
      if (!topic) return "There's nothing in this thread to name it after yet.";
      transact(() => threadCommands.update(thread, { topic }));
      const { provider, ref } = sessionById(id)!;
      const { sessions } = providerOf(provider);
      if (ref !== undefined) await sessions.rename(sessions.nameOf(ref), topic);
      return `Renamed to **${topic}**.`;
    },
  },

  'bypass': {
    description: 'Let the agent do nearly everything without asking, or have it ask again',
    run(_text, { thread, session }) {
      const { provider, settings } = sessionById(session)!;
      const { name, bypass, bypassMeans, settings: schema } = providerOf(provider);
      const now = settingsOf(schema, settings);
      const isOn = Object.entries(bypass).every(([setting, value]) => isDeepStrictEqual(now[setting], value));
      const change = isOn ? Object.fromEntries(Object.keys(bypass).map((setting) => [setting, null])) : bypass;
      changeSettings({ threadId: thread, agent: provider, change }, saying);
      return isOn ? 'The agent asks for permission again.' : `In this thread, ${name} ${bypassMeans}.`;
    },
  },

  'goal': {
    description: "Give the agent a goal to work on turn after turn, until it says it's done",
    usage: '<goal> | show | pause | resume | clear',
    takesMarkdown: true,
    run: sayGoal,
  },

  'recap': {
    description: 'Summarize the thread for you',
    async run(_text, { thread, meanwhile, signal }) {
      meanwhile('Summarizing the thread…');
      return (await recapOf(thread, signal)) ?? "There's nothing to summarize yet.";
    },
  },

  'skills': {
    description: "List the agent's own skills and commands",
    async run(_text, { session: id, meanwhile, signal }) {
      const session = sessionById(id)!;
      meanwhile(`Asking ${providerOf(session.provider).name}…`);
      const { skills, without } = await skillsOf(session, signal);
      const lines = skills.map(({ name, description }) => lineOf(`/${name}`, description));
      return listOf(lines, 'It has no skills or commands of its own.', without);
    },
  },

  'sessions': {
    description: "List the agent's sessions, or show how one started",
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
    description: "Resume one of the agent's sessions",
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
          ? `This thread already continues **${found.title}**.`
          : `**${found.title}** already has a thread: **${topicOf(its)}**.`;
      }
      const whole = { ...found, cwd: found.cwd ?? cwd };
      if (isUnused(thread)) {
        transact(() => {
          threadCommands.update(thread, { topic: found.title });
          takeOver(id, thread, whole);
        });
        return `This thread now continues **${found.title}**.`;
      }
      show(transact(() => startThreadWith(agent, whole, found.title)));
      return `Continues in **${found.title}**.`;
    },
  },

  'import': {
    description: "Import the agent's sessions in this folder, or all of them, as threads",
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
      if (threads.length + known + failed === 0) return 'No sessions to import.';
      return [
        `Imported ${counted(threads.length)}.`,
        ...(known > 0 ? [`${known} already ${known === 1 ? 'has' : 'have'} a thread.`] : []),
        ...(failed > 0 ? [`${failed} couldn't be read.`] : []),
      ].join(' ');
    },
  },

  'instructions': {
    description: 'Create a thread with instructions for later',
    usage: '<instructions>',
    takesMarkdown: true,
    run(instructions) {
      if (!instructions) throw new NotItsUsage();
      const topic = topicFrom(instructions);
      const { shortCode } = transact(() => threadCommands.create({ topic, instructions, status: 'Open' }));
      return `Thread created: ${shortCode} — ${topic}`;
    },
  },

  'pr2md': {
    description: 'Save a pull request and its discussion to this thread as Markdown',
    usage: '[number | link on github.com]',
    async run(text, { thread, session: id, meanwhile }) {
      const named = pullRequestNamed(text);
      if (text && !named) throw new NotItsUsage();
      const folder = folderOf(sessionById(id)!);
      if (!folder) return 'This thread has no folder yet.';
      meanwhile('Reading the pull request…');
      const read = await pullRequestAsMarkdown(await realPathOf(folder), named);
      if (read.text === undefined) return `The branch \`${read.branch}\` has no pull request.`;
      const title = `PR #${read.number}: ${read.title}`;
      transact(() => chatCommands.createArtifact({ artifactType: 'markdown', title, content: read.text, threadId: thread }));
      return `Saved **${title}** to this thread's artifacts.`;
    },
  },

  'add-dir': {
    description: 'Give the agent access to another folder',
    usage: '<folder> [--remember]',
    async run(text, { session: id }) {
      const session = sessionById(id)!;
      const typed = text.replace(REMEMBER, '').trim();
      if (!typed) throw new NotItsUsage();
      const folder = folderTyped(typed, folderOf(session));
      transact(() => changeSession(id, { addDirs: [...new Set([...(session.addDirs ?? []), folder])] }));
      const isForFiles = (await forFilesAlone({ ...session, addDirs: [folder] })).length > 0;
      const but = isForFiles
        ? " Its commands and skills are left out: some may run programs without asking, and the folder isn't trusted. A thread that works there asks about it."
        : '';
      if (!REMEMBER.test(text)) return `The agent can use \`${folder}\` in this thread from the next turn on.${but}`;

      const { config } = providerOf(session.provider);
      const known = await config.read(config.folders);
      await config.write(config.folders, [...new Set([...(Array.isArray(known) ? (known as unknown[]) : []), folder])]);
      // One that is open already may keep the folders it was opened with
      return `The agent can use \`${folder}\` in this thread from the next turn on, and in every thread that begins after this.${but}`;
    },
  },

  'set-dir': {
    description: 'Open a folder in Code and work there, in a new thread if needed',
    usage: '<folder>',
    run(typed, { thread, session: id, show }) {
      if (!typed) throw new NotItsUsage();
      const session = sessionById(id)!;
      const folder = folderTyped(typed, folderOf(session));
      const whatElse = 'The folder is open in Code too, so new threads work there as well.';
      return transact(() => {
        workFrom(folder);
        if (session.ref === undefined && isUnused(thread)) {
          changeSession(id, { cwd: folder });
          return `This thread now works in \`${folder}\`. ${whatElse}`;
        }
        // A session stays where it was started
        const { provider, addDirs, settings } = session;
        const { id: other } = threadCommands.create({ topic: `New session in ${path.basename(folder)}`, instructions: '' });
        update(other, { agent: provider, plan: threadQueries.byId(thread)!.plan });
        addSession({ thread: other, provider, cwd: folder, addDirs, settings });
        show(other);
        return `Started **${topicOf(other)}**. ${whatElse}`;
      });
    },
  },
};

// ─── What they share ─────────────────────────────────────────────────────────

/** The word by which a folder is for the agent's sessions to come as well, and not for the thread's alone */
const REMEMBER = /(^|\s)--remember(?=\s|$)/;

const wordsIn = (text: string): string[] => text.split(/\s+/).filter(Boolean);

/** A value as it is typed: JSON where it is that, and the words themselves where it is not */
function valueTyped(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** A folder as it is typed, which has to be there */
function folderTyped(text: string, from = os.homedir()): string {
  const folder = path.resolve(from, text.replace(/^~(?=\/|$)/, os.homedir()));
  if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`There's no folder \`${folder}\``);
  return folder;
}

const topicOf = (thread: IdOf): string => threadQueries.byId(thread)?.topic ?? '';

const counted = (sessions: number): string => `${sessions} session${sessions === 1 ? '' : 's'}`;

const listed = ({ id: agent }: AgentProvider, sessions: SessionSummary[]): CommandAnswer =>
  sessions.length === 0
    ? 'No sessions found.'
    : { text: counted(sessions.length), blocks: [{ type: 'session-list', props: { agent, sessions } }] };
