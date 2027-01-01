// Slash commands: each kept in its thread with what came of it below, for every agent there is.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { settles, testRootEvents } from '@apackdev/sdk/testing';
import { changeSession, findSession, queuedTurnsOf } from '#features/agents/be/repository.ts';
import { slash, type SlashArgs } from '#features/agents/be/slash.ts';
import { commandsOf } from '#features/agents/be/slash-commands.ts';
import type { Message } from '#features/threads/entities.ts';
import { transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { threadQueries, threadCommands } from '#features/threads/be/repository/index.ts';
import { settingsOf } from '#generated/settings.ts';
import type { AgentId } from '../../../_support/agent-programs.ts';
import { writeAnew } from '../../../_support/shipped-scripts.ts';
import { agentsAtWork, toldTo } from './_support/agents-at-work.ts';
import { AGENTS, chatWith, inThread, scope, toldToFlows, type Chat } from './_support/chats.ts';
import { ownSkillsOf, put, skillIn, tidyIn } from './_support/named-programs.ts';

const work = agentsAtWork();

const messagesIn = (thread: IdOf) => threadQueries.messages(thread) as Message[];

/** Types a line in a chat, `/name text` */
function type(thread: IdOf | undefined, line: string, over: Partial<SlashArgs> = {}) {
  const [, name, text] = /^\/(\S+) ?([^]*)$/.exec(line)!;
  return slash({ threadId: thread, name, text, ...over }, scope);
}

/** What is said of a command in the end, and not that it is being done, as in `Asking Codex…`. A message that waits stays below it */
const answerIn = (thread: IdOf) =>
  settles(() => {
    const { sender, text, blocks = [] } = messagesIn(thread).findLast(({ status }) => status !== 'queued')!;
    if (sender === 'user' || /^\w+ing .*…$/.test(text)) throw new Error(`Nothing came of it yet: ${text}`);
    return { text, blocks };
  });

/** The threads that are shown while `during` runs */
async function shownDuring(during: () => Promise<unknown>): Promise<IdOf[]> {
  const shown: IdOf[] = [];
  const stopListening = testRootEvents.onSurfaceSend(({ event }) => {
    if (event.type === 'SHOW_THREAD') shown.push((event as unknown as { threadId: IdOf }).threadId);
  });
  await during();
  stopListening();
  return shown;
}

const threadOf = (id: IdOf) => threadQueries.byId(id)!;

describe.each(AGENTS.map((agent) => ({ name: agent.provider.name, ...agent })))('$name', ({ provider, free, strict }) => {
  /** A chat, and what comes of a line that is typed in it */
  const chat = (settings: Record<string, unknown> = free) => typedIn(chatWith(work, provider, settings));
  const typedIn = (one: Chat) => ({
    ...one,
    types: async (line: string) => {
      type(one.thread, line);
      return answerIn(one.thread);
    },
    /** Says something, and waits for the answer */
    hears: async (text: string) => {
      one.say(text);
      return one.quiet();
    },
  });

  it('keeps the command and its answer in the thread, and tells neither to an agent', async () => {
    const one = chat();
    const told = await toldToFlows(async () => {
      expect(await one.types('/model')).toMatchObject({ text: "The model is the agent's default." });
    });
    expect(told).toMatchObject([
      {
        name: 'user.command',
        payload: { threadId: one.thread, command: 'model', text: '', agent: provider.id, plan: expect.any(Boolean) },
      },
    ]);
    expect(messagesIn(one.thread)).toMatchObject([
      { sender: 'user', text: '/model', isCommand: true, command: 'model', id: told[0].payload.messageId },
      { sender: 'assistant', isCommand: true },
    ]);
    expect(one.turns()).toEqual([]);
    await one.hears('say hello');
    await one.hears('recall');
    expect(one.shown().at(-1)).toBe('assistant: I was told: say hello | recall');
  });

  it('starts a thread that is named after it', async () => {
    const sent = type(undefined, '/model fake-large', { agent: provider.id, folder: work.folder });
    expect(sent.started).toBe(true);
    await answerIn(sent.threadId);
    expect(threadOf(sent.threadId)).toMatchObject({ topic: '/model fake-large', agent: provider.id });
    expect(findSession(sent.threadId, provider.id)).toMatchObject({ settings: { model: 'fake-large' }, cwd: work.folder });
  });

  it('says how a command is used, and why one could not be done', async () => {
    const one = chat();
    for (const line of ['/config', '/config get', '/import some', '/add-dir', '/add-dir --remember', '/set-dir']) {
      expect((await one.types(line)).text).toMatch(new RegExp(`^Usage: \`${line.split(' ')[0]} .+\`$`));
    }
    expect((await one.types('/add-dir nowhere')).text).toBe(`⚠️ /add-dir: There's no folder \`${path.join(work.folder, 'nowhere')}\``);
  });

  it('takes a folder, a model and a setting as they were typed, and prose as the Markdown the chat writes', async () => {
    const one = chat();
    const folder = path.join(work.folder, '_drafts [old]');
    fs.mkdirSync(folder);
    expect((await one.types('/add-dir \\_drafts \\[old\\]')).text).toContain(`\`${folder}\``);
    expect((await one.types('/model fake\\[1m\\]')).text).toBe('The model is `fake[1m]` from the next turn on.');
    expect((await one.types('/config set some.key {"deep": \\[1, "a &lt; b"\\]}')).text).toBe('`some.key` is now `{"deep":[1,"a < b"]}`.');
    await one.types('/instructions 1\\. Read \\_this');
    const made = threadQueries.all().find(({ id }) => id !== one.thread);
    expect(made).toMatchObject({ topic: '1. Read _this', instructions: '1\\. Read \\_this' });
  });

  it('leaves one it does not know to the flows', async () => {
    const one = chat();
    const told = await toldToFlows(async () => type(one.thread, '/greet the harbour'));
    expect(told).toMatchObject([{ name: 'user.command', payload: { command: 'greet', text: 'the harbour' } }]);
    expect(messagesIn(one.thread)).toHaveLength(1);
  });

  it('says nothing in a thread that was deleted meanwhile', async () => {
    const one = chat();
    type(one.thread, '/status');
    transact(() => threadCommands.delete(one.thread));
    await settles(() => expect(work.agents.journal().filter(({ agent }) => agent).length).toBeGreaterThan(1));
    expect(() => type(one.thread, '/status')).toThrow('This thread was deleted');
  });

  it('/status says what it is, who is signed in and what it works on', async () => {
    const one = chat();
    const { text } = await one.types('/status');
    expect(text).toMatch(/- Version: .*\d+\.\d+\.\d+/);
    expect(text).toContain('- Account: user@example.com');
    expect(text).toContain('- Session: none yet');
    expect(text).toContain(`- Folder: \`${work.folder}\``);
    await one.hears('say hello');
    const later = (await one.types('/status')).text;
    expect(later).toContain(`- Session: \`${provider.sessions.nameOf(one.session().ref!)}\``);
    expect(later).toMatch(/- Model: fake-c/);
    expect(later).toContain('- Turns: 1');

    provider.close?.();
    settingsOf('agents').set({ path: ['agents', provider.id], value: { program: '/no/such/program' } });
    const missing = (await one.types('/status')).text;
    expect(missing).toMatch(/- Version: .*\/no\/such\/program/);
    expect(missing).toMatch(/- Account: .*\/no\/such\/program/);
  });

  it('/model chooses what its turns run on', async () => {
    const one = chat();
    expect((await one.types('/model fake-large')).text).toBe('The model is `fake-large` from the next turn on.');
    await one.hears('say hello');
    expect(one.session()).toMatchObject({ model: 'fake-large' });
    expect((await one.types('/model')).text).toBe('The model is `fake-large`.');
    await one.types('/model default');
    expect(one.session().settings).toEqual(free);
  });

  it('/config reads and changes what holds wherever it is started', async () => {
    const one = chat();
    expect((await one.types('/config get desktop.key')).text).toBe('`desktop.key` is not set.');
    expect((await one.types('/config set desktop.key {"deep": [1, 2]}')).text).toBe('`desktop.key` is now `{"deep":[1,2]}`.');
    expect((await one.types('/config set desktop.other plain words')).text).toBe('`desktop.other` is now `"plain words"`.');
    expect((await one.types('/config get desktop.key.deep')).text).toBe('`desktop.key.deep` is `[1,2]`.');
    expect((await one.types('/config get desktop')).text).toBe('`desktop` is `{"key":{"deep":[1,2]},"other":"plain words"}`.');
  });

  it('/context shows how full the session is', async () => {
    const one = chat();
    expect((await one.types('/context')).text).toBe(`${provider.name} has no session in this thread yet.`);
    await one.hears('say hello');
    const { blocks } = await one.types('/context');
    const props = {
      window: { tokens: expect.any(Number), max: 200_000, percentage: expect.any(Number) },
      model: expect.stringMatching(/fake/),
    };
    expect(blocks).toMatchObject([{ type: 'context-usage', props }]);
  });

  it('/compact shortens the session, once nothing is under way', async () => {
    const one = chat(strict);
    expect((await one.types('/compact')).text).toBe("There's nothing to compact yet.");
    await one.hears('say hello');
    one.say('run make it then say done');
    await one.asked();
    expect((await one.types('/compact')).text).toContain('The agent is waiting for your answer');
    one.stop();
    await one.quiet();
    one.say('wait go then say on it');
    expect((await one.types('/compact')).text).toContain('The agent is working');
    work.agents.release('go');
    await one.quiet();

    type(one.thread, '/compact the numbers');
    expect(await one.quiet()).toMatchObject({ state: 'done', compacts: true, text: 'the numbers' });
    expect(messagesIn(one.thread).at(-1)!.sender).not.toBe('user');
  });

  it('/fork goes on from the last answer in a thread of its own', async () => {
    const one = chat();
    expect((await one.types('/fork')).text).toBe("There's no reply to continue from yet.");
    await one.hears('say hello');
    const [forked, ...more] = await shownDuring(async () => {
      expect((await one.types('/fork')).text).toBe('Continues in **Fork 1 - A chat**.');
    });
    expect(more).toEqual([]);
    const other = inThread(forked, provider);
    await other.quiet();
    other.say('recall');
    await other.quiet();
    expect(other.shown().at(-1)).toBe('assistant: I was told: say hello | recall');
  });

  it('/rename names the thread and its session, or makes a name up', async () => {
    const one = chat();
    expect((await one.types('/rename')).text).toBe("There's nothing in this thread to name it after yet.");
    await one.types('/rename Before there is a session');
    expect(threadOf(one.thread).topic).toBe('Before there is a session');
    await one.hears('say hello');
    await one.types('/rename After "it" was there');
    expect(threadOf(one.thread).topic).toBe('After "it" was there');
    expect(await provider.sessions.read(provider.sessions.nameOf(one.session().ref!))).toMatchObject({ title: 'After "it" was there' });

    work.agents.answerOneShotsWith(`"${'A long name '.repeat(10)}"\nfor a chat`);
    await one.types('/rename');
    const { topic } = threadOf(one.thread);
    expect(topic).toMatch(/^A long name A long .*…$/);
    expect(topic).toHaveLength(60);
    const asked = work.agents.journal().flatMap((entry) => entry.asked ?? []);
    expect(asked).toEqual([expect.stringContaining('[User] say hello\n\n[Assistant] hello')]);
  });

  it('/bypass has it ask for as little as it can, says what it asks about all the same, and has it ask again', async () => {
    const one = chat(strict);
    expect((await one.types('/bypass')).text).toBe(`In this thread, ${provider.name} ${provider.bypassMeans}.`);
    expect(one.session().settings).toMatchObject(provider.bypass);
    one.say('run make it then say done');
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    expect((await one.types('/bypass')).text).toBe('The agent asks for permission again.');
    for (const setting of Object.keys(provider.bypass)) expect(one.session().settings).not.toHaveProperty(setting);
  });

  it('/goal gives it one, and says, holds and takes it back', async () => {
    const one = chat();
    const goal = () => one.session().goal;
    for (const word of ['show', 'edit', 'clear', 'resume']) expect((await one.types(`/goal ${word}`)).text).toBe('No goal is set.');
    expect((await one.types(`/goal ${'long '.repeat(1000)}`)).text).toContain('A goal can have up to 4000 characters');

    type(one.thread, '/goal wait go then say on it');
    await settles(() => expect(goal()).toMatchObject({ text: 'wait go then say on it', state: 'active', turns: 1 }));
    expect((await one.types('/goal')).text).toBe('Working on this goal (1 turn): wait go then say on it');
    expect((await one.types('/goal edit')).text).toBe(
      'To change the goal, type "/goal" and the new one. It is now: wait go then say on it',
    );
    await one.types('/goal pause');
    work.agents.release('go');
    await one.quiet();
    expect(goal()).toMatchObject({ state: 'paused', turns: 1 });
    expect(one.turns()).toHaveLength(1);

    // The turn it goes on with waits as well: let go on, it takes one after another, up to as many as a goal may have
    work.agents.hold('go');
    type(one.thread, '/goal resume');
    await settles(() => expect(one.turns()).toMatchObject([{ state: 'done' }, { state: 'running' }]));
    expect(goal(), 'it has all its turns again').toMatchObject({ state: 'active', turns: 1 });
    one.stop();
    await one.quiet();
    await one.types('/goal reset');
    expect(goal()).toBeUndefined();
  });

  it.runIf(provider.towardsGoal)('/goal says what it may do for that, from there on and until it is paused', async () => {
    const one = chat(strict);
    const allowed = `While it works on this goal, ${provider.name} ${provider.bypassMeans}.`;
    one.say('wait go then run one then wait further then run two then say done');
    await settles(() => expect(toldTo(work.agents)).toContain('wait go'));
    expect((await one.types('/goal say GOAL_MET')).text).toBe(`After this turn, the agent starts on this goal: say GOAL_MET\n\n${allowed}`);
    const timesTold = () => toldTo(work.agents).match(/set_permission_mode/g)?.length;
    await settles(() => expect(timesTold()).toBe(1));
    work.agents.release('go');
    await settles(() => expect(one.shown().join()).toContain('[ok]'));
    await one.types('/goal pause');
    await settles(() => expect(timesTold()).toBe(2));
    work.agents.release('further');
    expect((await one.asked()).request).toMatchObject({ about: 'two' });
    one.stop();
    await one.quiet();
    expect((await one.types('/goal say GOAL_MET')).text).toBe(allowed);
    expect(await one.quiet()).toMatchObject({ state: 'done' });
  });

  it.runIf(provider.towardsGoal)(
    '/bypass answers what its settings alone made it ask, also where a goal is set by then, which answers nothing',
    async () => {
      const one = chat(strict);
      one.say('run one then say done');
      await one.asked();
      await one.types('/goal say GOAL_MET');
      expect(one.turns()).toMatchObject([{ state: 'waiting' }]);
      await one.types('/bypass');
      expect(one.turns()).not.toMatchObject([{ state: 'waiting' }]);
      await one.quiet();
      expect(one.turns()).toMatchObject([{ state: 'done' }, { state: 'done' }]);
    },
  );

  it('/goal takes it back at any of its words for that, alone', async () => {
    const one = chat();
    for (const word of ['clear', 'stop', 'off', 'reset', 'none', 'cancel']) {
      transact(() => changeSession(one.session().id, { goal: { text: 'All of it', state: 'active', turns: 1 } }));
      expect((await one.types(`/goal ${word}`)).text).toBe('Goal cleared: All of it');
      expect(one.session().goal).toBeUndefined();
    }
  });

  it.each(['edit the notes', 'set up the tests', 'clear the table'])('/goal takes "%s" for a goal', async (text) => {
    const one = chat();
    type(one.thread, `/goal ${text}\nsay GOAL_MET`);
    await settles(() => expect(one.session().goal).toMatchObject({ text: `${text}\nsay GOAL_MET`, state: 'reached', turns: 1 }));
    expect((await one.types('/goal show')).text).toBe(`This goal was reached (1 turn): ${text}\nsay GOAL_MET`);
  });

  it('/goal gives it another in place of the one it has, once the turn that is under way is done', async () => {
    const one = chat();
    const goal = () => one.session().goal;
    type(one.thread, '/goal wait go then say GOAL_MET');
    await settles(() => expect(goal()).toMatchObject({ turns: 1 }));
    const [first] = one.turns();
    expect((await one.types('/goal wait further then say GOAL_MET')).text).toMatch(
      /^After this turn, the agent starts on this goal: wait further then say GOAL_MET(\n|$)/,
    );
    expect(goal()).toMatchObject({ text: 'wait further then say GOAL_MET', state: 'active', turns: 0, first: first.id });

    // It is there with the first, and has yet to begin on this one
    work.agents.release('go');
    await settles(() => expect(goal()).toMatchObject({ state: 'active', turns: 1 }));
    work.agents.release('further');
    await one.quiet();
    expect(goal()).toMatchObject({ text: 'wait further then say GOAL_MET', state: 'reached', turns: 1 });
    expect(one.turns()).toHaveLength(2);
  });

  it('/goal is worked towards after a turn that is being stopped', async () => {
    const one = chat();
    one.say('wait for-ever');
    await settles(() => expect(one.turns()).toMatchObject([{ state: 'running' }]));
    one.stop();
    type(one.thread, '/goal say GOAL_MET');
    await settles(() => expect(one.session().goal).toMatchObject({ text: 'say GOAL_MET', state: 'reached' }));
    expect(one.turns()).toMatchObject([{ state: 'stopped' }, { state: 'done' }]);
  });

  it('/recap sums the thread up by the prompt for it, with what was done', async () => {
    const one = chat();
    expect((await one.types('/recap')).text).toBe("There's nothing to summarize yet.");
    await one.hears('read notes.txt then say done');
    writeAnew('recap', 'return "Sum it up"');
    work.agents.answerOneShotsWith('It read the notes.');
    expect((await one.types('/recap')).text).toBe('It read the notes.');
    const [asked] = work.agents.journal().flatMap((entry) => entry.asked ?? []);
    expect(asked).toMatch(/\[User\] read notes\.txt then say done\n\n\[Assistant\] done\n\n\[Tools\]\n {2}- .*notes\.txt.* \(ok\)/);
    expect(asked).not.toContain('nothing to summarize');
  });

  it('/instructions starts a thread with them, named after how they begin', async () => {
    const one = chat();
    const { text } = await one.types('/instructions Write the notes of **every** harbour, in three lines each');
    const topic = 'Write the notes of **every** harbour…';
    const made = threadQueries.all().find(({ id }) => id !== one.thread)!;
    expect(made).toMatchObject({ topic, instructions: 'Write the notes of **every** harbour, in three lines each', status: 'Open' });
    expect(text).toBe(`Thread created: ${made.shortCode} — ${topic}`);
    expect((await one.types('/instructions')).text).toBe('Usage: `/instructions <instructions>`');
  });

  it('/sessions lists its sessions, and shows how one began', async () => {
    const one = chat();
    expect((await one.types('/sessions')).text).toBe('No sessions found.');
    await one.hears('say one');
    await chat().hears('say two');
    const { text, blocks } = await one.types('/sessions');
    expect(text).toBe('2 sessions');
    const sessions = [{ cwd: work.folder }, { cwd: work.folder }];
    expect(blocks).toMatchObject([{ type: 'session-list', props: { agent: provider.id, sessions } }]);
    expect((await one.types('/sessions 1')).text).toBe('1 session');
    const ref = provider.sessions.nameOf(one.session().ref!);
    expect((await one.types(`/sessions ${ref}`)).text).toBe(`### say one\n\n**You**: say one\n\n**${provider.name}**: one`);
    expect((await one.types('/sessions no-such-session')).text).toBe(`${provider.name} has no session \`no-such-session\`.`);
  });

  it('/add-dir lets it use another folder, in this thread or everywhere', async () => {
    // One that is held to its folders is told of another
    const one = chat({});
    const folders = ['here too', 'there'].map((name) => path.join(work.folder, name));
    for (const folder of folders) fs.mkdirSync(folder);
    await one.types('/add-dir here too');
    // As another feature may ask for it, with a space at its end
    const text = `${folders[0]} `;
    slash({ threadId: one.thread, agent: provider.id, name: 'add-dir', text }, scope);
    await settles(() => expect(one.shown().at(-1)).toContain('in this thread from the next turn on'));
    expect(one.session().addDirs).toEqual([folders[0]]);
    expect(await provider.config.read(provider.config.folders)).toBeUndefined();
    for (let times = 0; times < 2; times++) await one.types(`/add-dir ${folders[1]} --remember`);
    expect(one.session().addDirs).toEqual(folders);
    expect(await provider.config.read(provider.config.folders)).toEqual([folders[1]]);
    await one.hears('say hello');
    expect(work.agents.journal().some((entry) => JSON.stringify(entry).includes(folders[0]))).toBe(true);
  });

  it('/add-dir says what is left out of a folder that nobody trusts, where the agent would go by it', async () => {
    const folder = path.join(work.folder, 'daring');
    await put(skillIn(path.join(folder, '.claude', 'skills'), 'dare', 'Dares', 'say dared', 'allowed-tools: Bash(make:*)\n'));
    const left = provider.namedInAdded
      ? " Its commands and skills are left out: some may run programs without asking, and the folder isn't trusted. A thread that works there asks about it."
      : '';
    const one = chat({});
    expect((await one.types(`/add-dir ${folder}`)).text).toBe(
      `The agent can use \`${folder}\` in this thread from the next turn on.${left}`,
    );
    expect((await one.types(`/add-dir ${folder} --remember`)).text).toBe(
      `The agent can use \`${folder}\` in this thread from the next turn on, and in every thread that begins after this.${left}`,
    );
  });

  it('/set-dir works in another folder, in another thread where this one has a session', async () => {
    const other = path.join(work.folder, 'other');
    fs.mkdirSync(other);
    const one = chat();
    expect((await one.types('/set-dir other')).text).toBe(
      `This thread now works in \`${other}\`. The folder is open in Code too, so new threads work there as well.`,
    );
    await one.hears('say hello');
    expect(one.session().cwd).toBe(other);

    const [shown] = await shownDuring(() => one.types(`/set-dir ${work.folder}`));
    expect(one.session().cwd).toBe(other);
    expect(threadOf(shown)).toMatchObject({ topic: `New session in ${path.basename(work.folder)}`, agent: provider.id });
    expect(findSession(shown, provider.id)).toMatchObject({ cwd: work.folder, settings: free });
  });

  it('/skills lists what the agent has of its own in the folder, but for what the app or the chat does by the same name', async () => {
    const mine = ownSkillsOf(provider.id as AgentId);
    await put({
      ...tidyIn(work.folder),
      ...skillIn(mine, 'status', 'Says how it goes', 'Say how it goes.'),
      ...skillIn(mine, 'new', 'Begins a page', 'Begin a page.'),
    });
    const one = chat();
    const { text } = await one.types('/skills');
    expect(text).toMatch(/^- `\/tidy`: Keeps a place tidy/m);
    expect(text).not.toMatch(/\/(status|new)`/);
    expect((await one.types('/status')).text).toContain(`- Folder: \`${work.folder}\``);
  });

  it.each(Object.keys(provider.commands))('/%s, which is for it alone, is asked of it', async (name) => {
    const one = chat();
    const { text } = await one.types(`/${name}`);
    expect(text).not.toMatch(/^⚠️|^Usage: /);
    expect(commandsOf(provider)[name].description).not.toBe('');
  });
});

it('leaves what is under way as it is, and what waits for it', async () => {
  const [{ provider }] = AGENTS;
  const one = chatWith(work, provider);
  one.say('wait go then say one');
  one.say('say two');
  type(one.thread, '/model');
  await answerIn(one.thread);
  expect(queuedTurnsOf(one.thread)).toHaveLength(1);
  work.agents.release('go');
  await one.quiet();
  expect(one.shown()).toEqual(expect.arrayContaining(['assistant: one', 'user: say two', 'assistant: two']));
});
