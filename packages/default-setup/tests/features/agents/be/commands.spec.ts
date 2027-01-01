// What a window asks of the agents and reads of them, by the way it has to: the app's asks and its live views.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AttentionItem } from '@apackdev/sdk/define';
import { untypedAsk } from '@apackdev/sdk/events';
import { settles, testRootEvents } from '@apackdev/sdk/testing';
import { startApp } from '@apackdev/tools/testing/harness';
import type { FoundSkills } from '#features/agents/be/provider.ts';
import { agentProviders } from '#features/agents/be/providers/index.ts';
import { fork } from '#features/agents/be/fork.ts';
import { settingsOf as withDefaults } from '#features/agents/be/settings-schema.ts';
import { rememberFolder } from '#features/code/be/last-folder.ts';
import {
  addSession,
  addTurn,
  changeSession,
  changeTurn,
  findSession,
  removeThreadRows,
  sessionsOf,
  turnsOf,
} from '#features/agents/be/repository.ts';
import {
  agentViews,
  type AgentInfo,
  type Chosen,
  type SessionInfo,
  type UsageReport,
  type WaitingRequest,
} from '#features/agents/be/views.ts';
import { query, transact, update } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { threadQueries, threadCommands, chatCommands } from '#features/threads/be/repository/index.ts';
import { settingsOf } from '#generated/settings.ts';
import type { AgentId } from '../../../_support/agent-programs.ts';
import { answered, refused } from '../../../_support/asks.ts';
import { agentsAtWork, inMode } from './_support/agents-at-work.ts';
import { AGENTS, chatWith, quietIn, scope, toldToFlows, type Agent } from './_support/chats.ts';
import { ownSkillsOf, put, skillIn, tidyIn } from './_support/named-programs.ts';

const work = agentsAtWork();
const [claude, codex] = AGENTS;

/** The connection of the window that asks */
const window = { client: 'c-main' };

async function openApp() {
  const app = await startApp({ systems: ['threads'] });
  await app.connect();
  return {
    ...app,
    asked: (type: string, args: object, from: { client?: string } = window) => app.ask('agents', type, args, from),
    /** What a view tells the window now, as a list */
    following: <Row>(view: string) => {
      const { updates } = app.watchView<Row[]>('agents', view);
      return () => {
        const update = updates.at(-1);
        return update?.ok ? update.value : [];
      };
    },
    /** The threads all windows were told to show */
    shown: () => app.emitted('threads').flatMap((event) => (event.type === 'SHOW_THREAD' ? [event.threadId] : [])),
  };
}

const settings = () => settingsOf('agents');
/** The mode a thread's agent is in, by its id */
const modeOf = (threadId: IdOf) => agentViews.chosen({ threadId }).mode;
const thread = (threadId: unknown) => threadQueries.byId(threadId as IdOf)!;

describe('what is said', () => {
  it('starts a thread, which the window opens that said it, and every window where none did', async () => {
    const app = await openApp();
    const said = await app.asked('send', { text: 'say hello', folder: work.folder });
    expect(said).toMatchObject({ ok: true, value: { started: true, threadId: expect.any(String), messageId: expect.any(String) } });
    await app.settle();
    expect(app.shown()).toEqual([]);

    const unasked = await app.asked('send', { text: 'say hello', folder: work.folder }, {});
    if (!said.ok || !unasked.ok) throw new Error('It was not said');
    const [first, second] = [said.value, unasked.value] as Array<{ threadId: IdOf }>;
    await app.settle();
    expect(app.shown()).toEqual([second.threadId]);
    for (const { threadId } of [first, second]) expect(await quietIn(threadId)).toMatchObject({ state: 'done' });
  });

  it('names the thread it starts after its words, without the address of what it refers to', async () => {
    const app = await openApp();
    const said = await app.asked('send', { text: 'say I read [Bread](apack-ref://page/Document-bread) first', folder: work.folder });
    const { threadId } = (said as { value: { threadId: IdOf } }).value;
    await quietIn(threadId);
    expect(thread(threadId).topic).toBe('say I read Bread first');
  });

  it('goes to the agent the thread is set to, in the mode that is chosen for it', async () => {
    const app = await openApp();
    const one = chatWith(work, claude.provider);
    expect(await app.asked('choose', { threadId: one.thread, agent: codex.provider.id, mode: 'plan' })).toMatchObject({ ok: true });
    await app.asked('send', { threadId: one.thread, text: 'say hello' });
    await one.quiet();
    const { id } = findSession(one.thread, codex.provider.id)!;
    expect(one.turns()).toMatchObject([{ session: id }]);
    expect(findSession(one.thread, codex.provider.id)).toMatchObject({ cwd: work.folder, settings: inMode(codex.provider, 'plan') });
    // What was chosen for the one is none of the other's
    expect(one.session().settings).toEqual({});
    // A list of threads can be narrowed down to those of an agent
    expect(thread(one.thread).tags).toEqual([claude.provider.id, codex.provider.id]);
  });

  it('goes to the agent of new threads in a new one, or to the one that was talked to last', async () => {
    const app = await openApp();
    const startedWith = async () => {
      const said = await app.asked('send', { text: 'say hello', folder: work.folder });
      const { threadId } = (said as { value: { threadId: IdOf } }).value;
      await quietIn(threadId);
      return thread(threadId).agent;
    };
    expect(await startedWith()).toBe(agentProviders()[0].id);
    chatWith(work, codex.provider).say('say hello');
    expect(await startedWith()).toBe(codex.provider.id);
    settings().set({ path: ['defaultAgent'], value: claude.provider.id });
    expect(await startedWith()).toBe(claude.provider.id);
    settings().set({ path: ['agents', claude.provider.id], value: { off: true } });
    expect(await startedWith()).toBe(codex.provider.id);
  });

  it('starts a thread in the mode that new ones are to start in, which moves none there is, or in the one said with it', async () => {
    const app = await openApp();
    const started = async (over: object = {}) => {
      const said = await app.asked('send', { text: 'say hello', folder: work.folder, agent: claude.provider.id, ...over });
      const { threadId } = (said as { value: { threadId: IdOf } }).value;
      await quietIn(threadId);
      return threadId;
    };
    const first = await started();
    settings().set({ path: ['agents', claude.provider.id, 'mode'], value: 'ask' });
    const others = [await started(), await started({ mode: 'plan' }), await started({ agent: codex.provider.id })];
    expect([first, ...others].map(modeOf)).toEqual(['edits', 'ask', 'plan', 'edits']);
    settings().reset(['agents', claude.provider.id, 'mode']);
    expect(modeOf(others[0]!)).toBe('ask');
  });

  it('is refused in a mode that its agent does not have, and starts no thread', async () => {
    const app = await openApp();
    const one = chatWith(work, claude.provider);
    const threads = query.of('Thread').ids();
    for (const [type, where] of [
      ['send', { threadId: one.thread }],
      ['send', { folder: work.folder }],
      ['choose', { threadId: one.thread, agent: codex.provider.id }],
      ['slash', { folder: work.folder, name: 'status' }],
    ] as const) {
      const refused = await app.asked(type, { ...where, text: 'say hello', mode: 'nonsense' });
      expect(refused).toMatchObject({
        ok: false,
        failure: { kind: 'invalid', message: expect.stringContaining('has no mode "nonsense"') },
      });
    }
    expect([query.of('Thread').ids(), one.shown(), one.turns()]).toEqual([threads, [], []]);
    expect(thread(one.thread).agent).toBe(claude.provider.id);
  });

  it('is refused in a thread that was deleted, and to an agent the app has no more', async () => {
    const app = await openApp();
    const one = chatWith(work, claude.provider);
    expect(await app.asked('send', { threadId: one.thread, text: 'say hello', agent: 'gone' })).toMatchObject({
      ok: false,
      failure: { kind: 'no-agent', message: expect.stringContaining('"gone"') },
    });
    transact(() => threadCommands.delete(one.thread));
    for (const type of ['send', 'choose']) {
      expect(await app.asked(type, { threadId: one.thread, text: 'say hello' })).toMatchObject({ ok: false, failure: { kind: 'gone' } });
    }
  });

  it('is told to the flows where the user said it, and not where a flow did', async () => {
    const app = await openApp();
    const one = chatWith(work, claude.provider);
    const said = { threadId: one.thread, text: 'say hello', mode: 'ask' };
    const messages = (told: Awaited<ReturnType<typeof toldToFlows>>) => told.filter(({ name }) => name === 'user.message');
    const byUser = await toldToFlows(async () => {
      await app.asked('send', said);
      await one.quiet();
    });
    expect(messages(byUser)).toMatchObject([
      { payload: { threadId: one.thread, messageId: one.turns()[0].message, text: 'say hello', agent: claude.provider.id, mode: 'ask' } },
    ]);
    const byFlow = await toldToFlows(async () => {
      await app.asked('send', said, {});
      await one.quiet();
    });
    expect(messages(byFlow)).toEqual([]);
    // The agent is told that nobody typed it
    expect(one.turns().map(({ composed }) => composed)).toEqual([undefined, true]);

    // One that waits is told with the mode it is for, which the agent is in once it takes it
    await app.asked('send', { ...said, text: 'wait go then say one' });
    const queued = await toldToFlows(() => app.asked('send', { ...said, mode: 'edits' }));
    expect([messages(queued).map(({ payload }) => payload.mode), modeOf(one.thread)]).toEqual([['edits'], 'ask']);
    work.agents.release('go');
    await one.quiet();
    expect(modeOf(one.thread)).toBe('edits');
  });
});

describe('a slash command', () => {
  it('is carried out where it is typed, or in a thread it starts', async () => {
    const app = await openApp();
    const one = chatWith(work, claude.provider);
    expect(await app.asked('slash', { threadId: one.thread, name: 'goal', text: 'show' })).toMatchObject({
      ok: true,
      value: { threadId: one.thread, started: false },
    });
    await settles(() => expect(one.shown()).toEqual(['user: /goal show', 'assistant: No goal is set.']));

    const started = await app.asked('slash', { name: 'goal', text: '', folder: work.folder });
    expect(started).toMatchObject({ ok: true, value: { started: true } });
    await app.settle();
    expect(app.shown()).toEqual([]);
    transact(() => threadCommands.delete(one.thread));
    expect(await app.asked('slash', { threadId: one.thread, name: 'goal', text: '' })).toMatchObject({
      ok: false,
      failure: { kind: 'gone' },
    });
  });

  it('opens the thread it goes on in, in the window it was typed in alone', async () => {
    const app = await openApp();
    const one = chatWith(work, claude.provider);
    one.say('say hello');
    await one.quiet();
    const sent: Array<{ client?: string; event: { type: string } }> = [];
    const stopListening = testRootEvents.onSurfaceSend(({ event }, client) => sent.push({ client, event }));
    await app.asked('slash', { threadId: one.thread, name: 'fork', text: '' });
    await settles(() => expect(one.shown().at(-1)).toMatch(/^assistant: Continues in/));
    stopListening();
    expect(sent.filter(({ event }) => ['OPEN_THREAD_CHAT', 'SHOW_THREAD'].includes(event.type))).toMatchObject([
      { client: window.client, event: { type: 'OPEN_THREAD_CHAT' } },
    ]);
  });
});

it('answers, stops and takes back what is under way, and says so where there is nothing to', async () => {
  const app = await openApp();
  const one = chatWith(work, claude.provider, claude.strict);
  one.say('run make it then say done');
  const { open, request } = await one.asked();
  if (request.kind !== 'permission') throw new Error(`It asks for ${request.kind}`);
  const answer = { messageId: open.messageId, blockId: open.blockId, response: { kind: 'permission', choice: 'no-such-choice' } };
  expect(await app.asked('answer', answer)).toMatchObject({ ok: false, failure: { kind: 'invalid' } });
  await app.asked('stop', { threadId: one.thread });
  expect(await one.quiet()).toMatchObject({ state: 'stopped' });
  expect(await app.asked('answer', answer)).toMatchObject({ ok: false, failure: { kind: 'gone' } });

  one.say('say one then wait go');
  const { messageId } = one.say('say two');
  expect(await app.asked('unqueue', { messageId })).toMatchObject({ ok: true });
  work.agents.release('go');
  await one.quiet();
  expect(one.shown()).toContain('user: (cancelled) say two');

  const [first] = threadQueries.messages(one.thread);
  const copied = await app.asked('fork', { threadId: one.thread, messageId: first.id });
  expect(copied).toMatchObject({ ok: true, value: { threadId: expect.any(String) } });
  for (const type of ['revert', 'summarize', 'fork']) {
    expect(await app.asked(type, { threadId: one.thread, messageId: 'Message-gone' })).toMatchObject({
      ok: false,
      failure: { kind: 'gone' },
    });
  }
  expect(await app.asked('revert', { threadId: one.thread, messageId: first.id })).toMatchObject({ ok: true });
  expect(one.shown()).toEqual([]);
  const unanswered = transact(() => chatCommands.addMessage({ threadId: one.thread, text: 'Hello', sender: 'user' }));
  expect(await app.asked('summarize', { threadId: one.thread, messageId: unanswered.id })).toMatchObject({
    ok: false,
    failure: { kind: 'nothing' },
  });
  const change = { threadId: one.thread, agent: claude.provider.id, change: { nonsense: true } };
  expect(await app.asked('changeSettings', change)).toMatchObject({ ok: false, failure: { kind: 'invalid' } });
});

describe('what an agent has of its own for a message to begin with', () => {
  it('is that of the folder where the message would go, in a thread and before there is one', async () => {
    const app = await openApp();
    await put(tidyIn(work.folder));
    settingsOf('code').set({ path: ['defaultBaseDirectory'], value: work.folder });
    const offers = async (where: object) => {
      const { skills } = await answered<FoundSkills>(app.asked('findSkills', where));
      return skills.some(({ name }) => name === 'tidy');
    };
    const empty = join(work.folder, 'empty');
    mkdirSync(empty);
    const threads = threadQueries.all().length;
    expect(agentViews.chosen({}).folder, 'which the window tells two places apart by').toBe(work.folder);
    for (const [{ provider }, { provider: other }] of [AGENTS, AGENTS.toReversed()]) {
      expect(await offers({ agent: provider.id, folder: work.folder })).toBe(true);
      expect(await offers({ agent: provider.id, folder: empty })).toBe(false);
      // In the folder of the app, or in none yet
      expect(await offers({ agent: provider.id })).toBe(true);
      expect(await offers({ agent: provider.id, pickFolder: true })).toBe(false);

      const { thread } = chatWith(work, provider);
      expect(await offers({ threadId: thread })).toBe(true);
      transact(() => changeSession(sessionsOf(thread)[0].id, { cwd: empty }));
      expect(await offers({ threadId: thread })).toBe(false);
      // The other one would go on there
      expect(await offers({ threadId: thread, agent: other.id })).toBe(false);
      expect(sessionsOf(thread)).toHaveLength(1);
      // Once it works somewhere else, each is asked about its own
      transact(() => {
        const session = addSession({ thread, provider: other.id, cwd: work.folder });
        addTurn({ thread, session, state: 'done', requests: [] });
      });
      expect(await offers({ threadId: thread, agent: other.id })).toBe(true);
      expect(await offers({ threadId: thread, agent: provider.id })).toBe(false);
    }
    expect(threadQueries.all()).toHaveLength(threads + AGENTS.length);
  });

  it('is also that of a folder which was added for the agent that the thread had before', async () => {
    const app = await openApp();
    const beside = join(dirname(work.folder), 'beside');
    await put(tidyIn(beside));
    const { thread } = chatWith(work, codex.provider);
    transact(() => changeSession(sessionsOf(thread)[0].id, { addDirs: [beside] }));
    const { skills } = await answered<FoundSkills>(app.asked('findSkills', { threadId: thread, agent: claude.provider.id }));
    expect(skills.map(({ name }) => name)).toContain('tidy');
  });

  it('is told in a line each, however much its agent has to read of it', async () => {
    const app = await openApp();
    for (const { provider } of AGENTS) {
      await put(skillIn(ownSkillsOf(provider.id as AgentId), 'long', 'word '.repeat(100).trim(), 'say done'));
      const { skills } = await answered<FoundSkills>(app.asked('findSkills', { agent: provider.id, folder: work.folder }));
      expect(skills.find(({ name }) => name === 'long')?.description).toMatch(/^(word ){10,40}word…$/);
    }
  });
});

it.each(['findSkills', 'findModels'])(
  'refuses %s in a thread that was deleted, for an agent the app has no more, and where that is not to be found',
  async (command) => {
    const app = await openApp();
    const one = chatWith(work, claude.provider);
    expect(await refused(app.asked(command, { threadId: one.thread, agent: 'gone' }))).toMatchObject({ kind: 'no-agent' });
    const file = join(work.folder, 'notes.txt');
    await put({ [file]: 'No program' });
    for (const { provider } of AGENTS) {
      settings().set({ path: ['agents', provider.id, 'program'], value: file });
      const why = { kind: 'not-there', message: `${provider.name} wasn't found at "${file}"` };
      expect(await refused(app.asked(command, { agent: provider.id, folder: work.folder }))).toMatchObject(why);
    }
    transact(() => threadCommands.delete(one.thread));
    expect(await refused(app.asked(command, { threadId: one.thread }))).toMatchObject({ kind: 'gone' });
  },
);

describe('a short answer', () => {
  const nameIt = () => untypedAsk({ role: 'agents' }, 'ask', { system: 'Name it in a word', text: 'Apples and pears' });

  it('comes from the agent chosen for them, to whatever asks the role', async () => {
    await openApp();
    work.agents.answerOneShotsWith('Fruit\n');
    for (const { provider } of AGENTS) {
      settings().set({ path: ['oneOffAgent'], value: provider.id });
      expect(await nameIt()).toMatchObject({ ok: true, value: 'Fruit' });
    }
    const asked = work.agents.journal().flatMap(({ agent }) => agent ?? []);
    expect(asked).toEqual(AGENTS.map(({ provider }) => provider.id));
  });

  it('that can not be had says why', async () => {
    await openApp();
    settings().set({ path: ['agents', agentProviders()[0].id], value: { program: '/no/such/program' } });
    expect(await nameIt()).toMatchObject({
      ok: false,
      failure: { kind: 'no-answer', message: expect.stringContaining('/no/such/program') },
    });
  });
});

describe('what a window reads', () => {
  it('is every agent there is, as plain data', async () => {
    const app = await openApp();
    const update = await app.watchView<AgentInfo[]>('agents', 'agents').next();
    if (!update.ok) throw new Error(update.error);
    expect(update.value.map(({ id, name }) => [id, name])).toEqual(agentProviders().map(({ id, name }) => [id, name]));
    expect(JSON.parse(JSON.stringify(update.value))).toEqual(update.value);
    for (const { commands } of update.value) {
      expect(commands).toContainEqual({ name: 'recap', description: expect.stringMatching(/./) });
      expect(commands).toContainEqual({ name: 'config', description: expect.any(String), usage: 'get <key> | set <key> <value>' });
    }
  });

  it('is the sessions of a thread, with what the next turn goes by and what the turns took', async () => {
    const app = await openApp();
    const one = chatWith(work, claude.provider, claude.free);
    const view = app.watchView<SessionInfo[]>('agents', 'sessions', { threadId: one.thread });
    const read = () => {
      const update = view.updates.at(-1);
      return update?.ok ? update.value : [];
    };
    for (const [text, took] of [['say one', 2000] as const, ['say two', 500] as const]) {
      one.say(text);
      const { id, startedAt } = await one.quiet();
      transact(() => changeTurn(id, { endedAt: startedAt! + took }));
    }
    one.say('say three', { agent: codex.provider.id });
    await one.quiet();
    await settles(() =>
      expect(read()).toMatchObject([
        {
          agent: claude.provider.id,
          cwd: work.folder,
          turns: 2,
          usage: { input: 200, output: 2, cacheRead: 40, cacheWrite: 10 },
          cost: expect.closeTo(0.02),
          took: 2500,
          terminal: `claude --resume ${one.session().ref}`,
        },
        { agent: codex.provider.id, turns: 1, usage: { input: 100, cacheWrite: 0 } },
      ]),
    );
    expect(read()[1]).not.toHaveProperty('cost');

    one.say('fail out of credit', { agent: claude.provider.id });
    await settles(() => expect(read()[0].error).toContain('out of credit'));
    expect(read()[1]).not.toHaveProperty('error');
    one.say('say four', { agent: codex.provider.id });
    await settles(() => expect(read()[1]).toMatchObject({ turns: 2 }));
    expect(read()[0]).not.toHaveProperty('error');
    await one.quiet();
  });

  it('is what a message goes to: an agent, its folder and its mode, of the thread, or of the one that is started with it', async () => {
    const [atlas, tides] = ['/work/atlas', '/work/tides'];
    rememberFolder(atlas);
    const app = await openApp();
    const one = chatWith(work, claude.provider);
    const chosen = (where: { threadId?: IdOf; agent?: string }) => {
      const { updates } = app.watchView<Chosen>('agents', 'chosen', where);
      return () => {
        const update = updates.at(-1);
        return update?.ok ? update.value : undefined;
      };
    };
    const its = chosen({ threadId: one.thread });
    const others = chosen({ threadId: one.thread, agent: codex.provider.id });
    const ofNew = chosen({});
    const ofNewWith = chosen({ agent: codex.provider.id });
    const isFree = { isModeHeld: false, isInTurn: false, isByItself: true, isEffortChosen: false, fast: false };
    /** One that is set to this, and to its defaults in all else */
    const setTo = ({ provider }: Agent, changed: Record<string, unknown> = {}) => ({
      agent: provider.id,
      settings: withDefaults(provider.settings, changed),
      ...isFree,
    });
    await settles(() => {
      const inEdits = (agent: Agent) => [work.folder, atlas].map((folder) => ({ folder, mode: 'edits', ...setTo(agent) }));
      expect([its(), ofNew()]).toEqual(inEdits(claude));
      expect([others(), ofNewWith()]).toEqual(inEdits(codex));
    });
    rememberFolder(tides);
    await settles(() => expect([its(), ofNew()]).toMatchObject([{ folder: work.folder }, { folder: tides }]));
    expect(agentViews.chosen({ folder: atlas })).toMatchObject({ folder: atlas });
    expect(agentViews.chosen({ pickFolder: true }).folder).toBeUndefined();

    // Nothing was ever chosen for this one, so its settings have no place yet for what new threads start in
    settings().reset(['agents', codex.provider.id]);
    settings().set({ path: ['agents', codex.provider.id, 'mode'], value: 'plan' });
    await settles(() => expect(ofNewWith()).toMatchObject({ mode: 'plan', settings: inMode(codex.provider, 'plan') }));
    expect(ofNew()).toMatchObject({ mode: 'edits' });
    one.work('ask');
    await settles(() => expect([its(), others()]).toMatchObject([{ mode: 'ask' }, { mode: 'ask' }]));

    transact(() => changeSession(one.session().id, { goal: { text: 'All of it', state: 'active', turns: 1 } }));
    await settles(() =>
      expect(its()).toEqual({
        folder: work.folder,
        mode: claude.provider.towardsGoal,
        ...setTo(claude, inMode(claude.provider, claude.provider.towardsGoal!)),
        isModeHeld: true,
      }),
    );
    transact(() => changeSession(one.session().id, { goal: undefined }));
    await settles(() => expect(its()).toMatchObject({ mode: 'ask', isModeHeld: false }));

    const custom = { sandbox: 'danger-full-access' };
    const two = chatWith(work, codex.provider, custom);
    expect(agentViews.chosen({ threadId: two.thread })).toEqual({ folder: work.folder, mode: undefined, ...setTo(codex, custom) });
  });

  it('is what the agent was allowed in the thread, until that is taken back', async () => {
    const app = await openApp();
    const one = chatWith(work, claude.provider);
    const allowed = { allowedTools: ['WebFetch(domain:example.com)', 'WebSearch'], addDirs: ['/work/state'] };
    transact(() => changeSession(one.session().id, allowed));
    const view = app.watchView<SessionInfo[]>('agents', 'sessions', { threadId: one.thread });
    await settles(() => expect(view.updates.at(-1)).toMatchObject({ value: [allowed] }));

    const revoke = (grant: string) => app.asked('revoke', { threadId: one.thread, agent: claude.provider.id, grant });
    for (const grant of ['WebSearch', '/work/state', 'Bash(rm:*)']) expect(await revoke(grant)).toMatchObject({ ok: true });
    await settles(() =>
      expect(view.updates.at(-1)).toMatchObject({ value: [{ allowedTools: ['WebFetch(domain:example.com)'], addDirs: [] }] }),
    );
  });

  it('is what every agent took over the last days, once where a thread goes on from another', async () => {
    const app = await openApp();
    const view = app.watchView<UsageReport>('agents', 'usage', { today: Date.now() });
    const read = () => {
      const update = view.updates.at(-1);
      if (!update?.ok) throw new Error(update?.error ?? 'Nothing was read yet');
      return update.value;
    };
    const one = chatWith(work, claude.provider, claude.free);
    one.say('say one');
    await one.quiet();
    one.say('say two', { agent: codex.provider.id });
    await one.quiet();
    const taken = {
      total: { turns: 2, costed: 1, cost: expect.closeTo(0.01) },
      agents: [
        { agent: claude.provider.id, turns: 1, read: 125, cached: 20, written: 1, costed: 1 },
        { agent: codex.provider.id, turns: 1, costed: 0 },
      ],
      threads: [{ thread: one.thread, topic: 'A chat', shortCode: expect.stringMatching(/^THR-\d+$/), turns: 2 }],
    };
    await settles(() => expect(read()).toMatchObject(taken));

    const messageId = threadQueries.messages(one.thread).at(-1)!.id;
    const other = fork({ threadId: one.thread, messageId }, scope).threadId;
    await quietIn(other);
    expect(turnsOf(other)).toHaveLength(2);
    // Asked for anew: what is followed says the same for as long as it has not read the copies
    const anew = await app.watchView<UsageReport>('agents', 'usage', { today: Date.now() }).next();
    expect(anew).toMatchObject({ ok: true, value: taken });
    transact(() => {
      removeThreadRows(one.thread);
      threadCommands.delete(one.thread);
    });
    await settles(() => expect(read()).toMatchObject({ total: { turns: 2 }, threads: [{ thread: other, turns: 2 }] }));
  });

  it('is what waits for the user in every thread, until it is answered', async () => {
    const app = await openApp();
    const waiting = app.following<WaitingRequest>('waiting');
    const attention = app.following<AttentionItem>('attention');
    const one = chatWith(work, claude.provider, claude.strict);
    one.say('run make it then say done');
    await one.asked();
    const other = chatWith(work, codex.provider);
    other.say('ask Which colour, 1\\. or 2\\.? red, blue');
    await other.asked();
    await settles(() =>
      expect(waiting()).toMatchObject([
        { threadId: one.thread, topic: 'A chat', agent: claude.provider.id, kind: 'permission', title: expect.stringMatching(/./) },
        { threadId: other.thread, agent: codex.provider.id, kind: 'question', title: 'Which colour, 1. or 2.?' },
      ]),
    );
    const [first, second] = waiting();
    const to = ({ messageId, threadId }: WaitingRequest) => ({ surface: 'threads', open: { type: 'OPEN_MESSAGE', threadId, messageId } });
    await settles(() =>
      expect(attention(), 'and the list of what needs them has it').toMatchObject([
        { id: first!.blockId, reason: 'permission', title: 'A chat', detail: first!.title, since: first!.since, ...to(first!) },
        { id: second!.blockId, reason: 'question', title: 'A chat', detail: second!.title, ...to(second!) },
      ]),
    );
    one.stop();
    other.stop();
    await settles(() => expect([...waiting(), ...attention()]).toEqual([]));

    one.say('plan # A house then say built', { mode: 'plan' });
    await one.asked();
    await settles(() => expect(attention(), 'a plan waits for a yes, as an action does').toMatchObject([{ reason: 'permission' }]));
    one.stop();
  });

  it('is what ends with the app: a turn that runs and a message that waits for one, but not what waits for the user', async () => {
    const app = await openApp();
    const underWay = app.following<string>('underWay');
    const one = chatWith(work, claude.provider, claude.strict);
    one.say('run make it then say done');
    await one.asked();
    const other = chatWith(work, codex.provider, codex.free);
    transact(() => update(other.thread, { topic: '' }));
    other.say('wait for-ever');
    await settles(() => expect(underWay()).toEqual([`${codex.provider.name} in “Untitled thread”`]));
    one.say('say two');
    await settles(() => expect(underWay()).toEqual([`${codex.provider.name} in “Untitled thread”`, `${claude.provider.name} in “A chat”`]));
    other.stop();
    one.stop();
    await settles(() => expect(underWay()).toEqual([]));
  });
});
