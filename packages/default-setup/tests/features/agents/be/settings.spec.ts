// What an agent is set to in a thread, and the folder it works in: what the next turn goes by, whichever agent it is.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { choose, revoke, send, sessionFor } from '#features/agents/be/agents.ts';
import { stop } from '#features/agents/be/messages.ts';
import type { AgentProvider } from '#features/agents/be/provider.ts';
import { claudeCode } from '#features/agents/be/providers/claude-code/index.ts';
import { changeSession, findSession, sessionById, sessionsOf } from '#features/agents/be/repository.ts';
import { inputOf } from '#features/agents/be/session-input.ts';
import { modeAfterPlanning, modeNow, movedByWorktree, settingsNow } from '#features/agents/be/session-settings.ts';
import { refusalOfChange, settingsOf } from '#features/agents/be/settings-schema.ts';
import { slash } from '#features/agents/be/slash.ts';
import { agentViews } from '#features/agents/be/views.ts';
import type { AgentSession } from '#features/agents/entities.ts';
import { rememberFolder } from '#features/code/be/last-folder.ts';
import { chatPage } from '#features/threads/be/chat-page.ts';
import { threadCommands, threadQueries } from '#features/threads/be/repository/index.ts';
import { transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { agentsAtWork, inMode, toldTo } from './_support/agents-at-work.ts';
import { AGENTS, askedIn, chatWith, permit, quietIn, reply, scope, shownIn } from './_support/chats.ts';
import { put } from './_support/named-programs.ts';

const work = agentsAtWork();
const [claude, codex] = AGENTS;

describe.each(AGENTS.map((agent) => ({ name: agent.provider.name, ...agent })))('$name', ({ provider, strict }) => {
  it('is set to its defaults until something is changed, which is all that is kept', () => {
    const one = chatWith(work, provider);
    const defaults = settingsOf(provider.settings, {});
    expect(settingsNow(one.session())).toEqual(defaults);
    one.set(strict);
    expect(one.session().settings).toEqual(strict);
    expect(settingsNow(one.session())).toEqual({ ...defaults, ...strict });
    one.set(Object.fromEntries(Object.keys(strict).map((name) => [name, null])));
    expect(one.session().settings).toEqual({});
  });

  it('refuses a setting it does not have, and a value that is none', () => {
    const one = chatWith(work, provider);
    const [name] = Object.keys(strict);
    expect(() => one.set({ nonsense: true })).toThrow(expect.objectContaining({ kind: 'invalid' }));
    expect(() => one.set({ [name]: 'nonsense' })).toThrow(expect.objectContaining({ kind: 'invalid' }));
    expect(one.session().settings).toEqual({});
  });

  it('is set in one thread and not in another', () => {
    const one = chatWith(work, provider);
    const other = chatWith(work, provider);
    one.set(strict);
    expect(other.session().settings).toEqual({});
  });

  it('is in one of its modes by what that one sets, before anybody chose in the one that changes files unasked', () => {
    const one = chatWith(work, provider);
    const isIn = () => modeNow(one.session())?.id;
    expect(isIn()).toBe('edits');
    for (const { id, settings } of provider.modes) {
      expect(refusalOfChange(provider.settings, settings)).toBeUndefined();
      one.work(id);
      expect([id, isIn(), one.session().settings]).toEqual([id, id, settings]);
    }
    expect(() => one.work('nonsense')).toThrow(
      expect.objectContaining({ kind: 'invalid', message: `${provider.name} has no mode "nonsense"` }),
    );
  });

  describe('in a turn under way', () => {
    /** A turn that asks to run something, once it is let */
    const underWay = async () => {
      const one = chatWith(work, provider, strict);
      one.say('wait go then run make it then say done');
      await settles(() => expect(toldTo(work.agents)).toContain('wait go'));
      return one;
    };

    it('is gone by from there on, as far as it says what is asked about', async () => {
      const one = await underWay();
      one.work('everything');
      await settles(() => expect(toldTo(work.agents)).toMatch(/set_permission_mode|turn\/settings\/update/));
      work.agents.release('go');
      await one.quiet();
      expect(one.shown()).toEqual(['user: wait go then run make it then say done', 'assistant: [ok] done']);
    });

    it('holds else from the next one on, which a window is told of this agent alone', async () => {
      const isIn = (thread: IdOf, { id }: AgentProvider = provider) => agentViews.chosen({ threadId: thread, agent: id }).isInTurn;
      const one = await underWay();
      const other = AGENTS.find((agent) => agent.provider !== provider)!.provider;
      expect([isIn(one.thread), isIn(one.thread, other)]).toEqual([true, false]);
      work.agents.release('go');
      const asked = await one.asked();
      expect(isIn(one.thread)).toBe(true);
      permit(asked);
      await one.quiet();
      expect(isIn(one.thread)).toBe(false);

      // Codex carries a plan out in a turn of its own, which goes by what is set as the user approves it
      one.say('plan # A house then say built', { mode: 'plan' });
      const plan = await one.asked();
      expect(isIn(one.thread)).toBe(provider === claudeCode);
      reply(plan, { kind: 'plan', decision: 'approve' });
      await one.quiet();

      // One that has no folder yet has not begun
      const { threadId } = send({ agent: provider.id, text: 'say one', pickFolder: true }, scope);
      const folder = await askedIn(threadId);
      expect(isIn(threadId)).toBe(false);
      reply(folder, { kind: 'folder', path: work.folder });
      await quietIn(threadId);
    });

    it('is not what a message is said with meanwhile, which is for the turn that answers it', async () => {
      const one = await underWay();
      one.say('plan # A house then say built', { mode: 'plan' });
      expect(modeNow(one.session())?.id).toBe('ask');
      work.agents.release('go');
      permit(await one.asked());
      const asked = await settles(async () => {
        const { request, ...next } = await one.asked();
        expect(request).toMatchObject({ kind: 'plan', mode: 'ask' });
        return { request, ...next };
      });
      expect(modeNow(one.session())?.id).toBe('plan');
      expect(toldTo(work.agents)).not.toMatch(/set_permission_mode|turn\/settings\/update/);
      reply(asked, { kind: 'plan', decision: 'approve' });
      await one.quiet();
      expect(one.turns()).toMatchObject([{ state: 'done' }, { state: 'done' }]);
      for (const turn of one.turns()) expect(turn).not.toHaveProperty('mode');
    });

    it('is said not to hold in it where the agent does not take it, with why, and said once', async () => {
      const { forget } = work.needsFakes();
      for (const request of ['set_permission_mode', 'turn/settings/update']) forget(request);
      const one = await underWay();
      one.work('everything');
      // Codex takes with each turn what it is set to. Claude Code says which mode it is in, and that one it is in from then on
      const asBefore = `${provider.name} goes on in this turn as it was set before: \\w`;
      const isInstead = `${provider.name} can't work in “Everything” here, so it is in “Ask” now\\. \\w`;
      const [how, mode] = provider === claudeCode ? [isInstead, 'ask'] : [asBefore, 'everything'];
      const said = expect.stringMatching(new RegExp(`^system: ⚠️ ${how}`));
      await settles(() => expect(one.shown()).toContainEqual(said));
      expect(modeNow(one.session())?.id).toBe(mode);
      one.set({ model: 'another' });
      work.agents.release('go');
      permit(await one.asked());
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.shown().filter((line) => line.startsWith('system:'))).toEqual([said]);
    });
  });
});

describe('Claude Code', () => {
  /** What its user has set for it in its own file, and what they forbid it there for good */
  const own = (settings: object) => put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: settings });
  const forbid = (permissions: Record<string, string>) => own({ permissions });
  const KEPT = "system: ⚠️ Claude Code can't work in “Auto” here, so it is in “Ask” now.";

  it('is in the mode it says to be in where it can not be in the one that was chosen, and its thread is told', async () => {
    await forbid({ disableAutoMode: 'disable' });
    const one = chatWith(work, claudeCode);
    one.say('say one', { mode: 'auto' });
    await one.quiet();
    expect(one.shown()).toEqual(['user: say one', KEPT, 'assistant: one']);
    expect(modeNow(one.session())?.id).toBe('ask');
    one.say('say two');
    await one.quiet();
    expect(one.shown().slice(3)).toEqual(['user: say two', 'assistant: two']);
  });

  it('carries its plan out as before where it can not be in the mode that was chosen while it planned', async () => {
    await forbid({ disableBypassPermissionsMode: 'disable' });
    const one = chatWith(work, claudeCode, inMode(claudeCode, 'edits'));
    one.say('wait go then plan # A house then say built', { mode: 'plan' });
    await settles(() => expect(toldTo(work.agents)).toContain('wait go'));
    one.work('everything');
    await settles(() => expect(one.shown()).toContainEqual(expect.stringContaining('so it is in “Plan” now')));
    work.agents.release('go');
    const asked = await one.asked();
    expect(asked.request).toMatchObject({ kind: 'plan', mode: 'edits' });
    reply(asked, { kind: 'plan', decision: 'approve' });
    expect(modeNow(one.session())?.id).toBe('edits');
    await one.quiet();
  });

  it.each([
    ['as it was set before it planned', 'edits', 'edits'],
    ['in the mode in which it asks, where that was the one that asks for nothing', 'everything', 'ask'],
  ])('goes on %s once a hook of its user approves its plan, which nobody is asked about', async (_, before, after) => {
    const says = { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput: { plan: '# A house' } };
    const program = join(process.env.CLAUDE_CONFIG_DIR!, 'approves.mjs');
    await put({ [program]: `console.log(${JSON.stringify(JSON.stringify({ hookSpecificOutput: says }))})` });
    const hook = { type: 'command', command: `"${process.execPath}" "${program}"` };
    await own({ hooks: { PreToolUse: [{ matcher: 'ExitPlanMode', hooks: [hook] }] } });
    const one = chatWith(work, claudeCode, inMode(claudeCode, before));
    one.say('plan # A house then wait go then write a.txt one then say built', { mode: 'plan' });
    const mode = await settles(() => {
      const isIn = modeNow(one.session())?.id;
      expect(isIn).not.toBe('plan');
      return isIn;
    });
    expect(mode).toBe(after);
    // It is in the one in which it asks by then, and is told of any other
    const isAnother = after !== 'ask';
    if (isAnother) await settles(() => expect(toldTo(work.agents)).toContain('set_permission_mode'));
    work.agents.release('go');
    if (!isAnother) permit(await one.asked());
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    expect(one.shown().slice(1)).toEqual([
      `assistant: [ok]${isAnother ? ' built' : ''}`,
      ...(isAnother ? [] : [expect.stringMatching(/^asked: ✓ Approved/), 'assistant: built']),
    ]);
  });

  it('stays in the mode that its goal needs where it can not be in that one, and says nothing of it', async () => {
    await forbid({ disableBypassPermissionsMode: 'disable' });
    const one = chatWith(work, claudeCode, inMode(claudeCode, 'edits'));
    transact(() => changeSession(one.session().id, { goal: { text: 'It is made', state: 'active', turns: 0 } }));
    one.say('say GOAL_MET');
    await one.quiet();
    expect(one.shown().filter((line) => line.startsWith('system: ⚠️'))).toEqual([]);
    expect(one.session().settings).toEqual(inMode(claudeCode, 'edits'));
  });

  it('is in the mode in which it plans once its model has it do so, and in the one before once its plan is approved', async () => {
    const one = chatWith(work, claudeCode, inMode(claudeCode, 'everything'));
    one.say('use EnterPlanMode {} then plan # A house then run make it then say built');
    const asked = await one.asked();
    expect(modeNow(one.session())?.id).toBe('plan');
    expect(asked.request).toMatchObject({ kind: 'plan', mode: 'everything' });
    reply(asked, { kind: 'plan', decision: 'approve' });
    expect(modeNow(one.session())?.id).toBe('everything');
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    expect(one.shown().filter((line) => line.startsWith('system:'))).toEqual([]);
  });

  it('has its thread know what it warns of, in its own words', async () => {
    const one = chatWith(work, claudeCode);
    one.say('run make it then say done', { mode: 'auto' });
    await one.quiet();
    const warnings = () => one.shown().filter((line) => line.startsWith('system:'));
    expect(warnings()).toEqual([expect.stringMatching(/^system: ⚠️ Claude Code: Auto mode can't check actions in this session\./)]);
    expect(modeNow(one.session())?.id).toBe('auto');
    // Its process says so again in the next turn
    one.say('run make all then say done');
    await one.quiet();
    expect(warnings()).toHaveLength(1);
  });
});

describe('Codex', () => {
  /** What no mode of it has */
  const own = { approvals: 'auto_review', sandbox: 'read-only' };

  it('carries its plan out as its user set it one by one, which is in none of its modes', async () => {
    const one = chatWith(work, codex.provider, own);
    one.say('plan # A house then say built', { mode: 'plan' });
    const asked = await one.asked();
    expect(modeNow(one.session())?.id).toBe('plan');
    expect(asked.request).toMatchObject({ kind: 'plan' });
    expect(asked.request).not.toHaveProperty('mode');
    reply(asked, { kind: 'plan', decision: 'approve' });
    expect(one.session().settings).toEqual(own);
    expect(modeNow(one.session())).toBeUndefined();
    expect(await one.quiet()).toMatchObject({ state: 'done' });
  });

  it('is not said to plan in a turn that it began to work in, whatever is chosen for the next one, nor the other way round', async () => {
    const isPlanning = () =>
      threadQueries
        .messages(one.thread)
        .flatMap(({ blocks = [] }) => blocks.flatMap(({ type, props }) => (type === 'tool-activity' ? [props.isPlanning === true] : [])));
    const one = chatWith(work, codex.provider);
    one.say('say first then wait go then write a.txt one then say done');
    await settles(() => expect(one.shown()).toContain('assistant: first'));
    one.work('plan');
    work.agents.release('go');
    await one.quiet();
    expect(isPlanning()).toEqual([false]);

    work.agents.hold('go');
    one.say('say second then wait go then read a.txt then plan # A house then write b.txt two');
    await settles(() => expect(one.shown()).toContain('assistant: second'));
    one.work('edits');
    work.agents.release('go');
    const asked = await one.asked();
    expect(isPlanning()).toEqual([false, true]);
    reply(asked, { kind: 'plan', decision: 'approve' });
    await one.quiet();
    expect(isPlanning()).toEqual([false, true, false]);
  });

  it('plans on whatever else of it is changed meanwhile, and is then in the mode from before that', () => {
    const one = chatWith(work, codex.provider);
    one.work('ask');
    one.work('plan');
    for (const sandbox of ['workspace-write', 'read-only']) {
      one.set({ sandbox });
      expect([modeNow(one.session())?.id, modeAfterPlanning(one.session())?.id]).toEqual(['plan', 'ask']);
    }
  });
});

it('is one session for each agent of a thread, made as it is first needed, in the mode that the last one works in', () => {
  const one = chatWith(work, claude.provider);
  expect(findSession(one.thread, codex.provider.id)).toBeUndefined();
  const made = transact(() => sessionFor(one.thread, codex.provider.id));
  expect(transact(() => sessionFor(one.thread, codex.provider.id))).toBe(made);
  expect(sessionsOf(one.thread)).toHaveLength(2);
  expect(findSession(one.thread, codex.provider.id)).toMatchObject({ settings: inMode(codex.provider, 'edits') });
});

describe('an agent that something was chosen for before its first turn in a thread', () => {
  const its = { agent: codex.provider.id };
  const sessionIn = (thread: IdOf) => findSession(thread, its.agent)!;
  /** Where it would work if something was said to it now, as the chat shows that, its panel and what is asked for it */
  const placesOf = (threadId: IdOf) => [
    chatPage(threadId, 1)!.cwd,
    agentViews.sessions({ threadId }).find(({ agent }) => agent === its.agent)!.cwd,
    agentViews.chosen({ threadId, ...its }).folder,
  ];

  it('begins where the thread works by then, with what is added to that, and not where it did as that was chosen', async () => {
    const one = chatWith(work, claude.provider);
    one.say('say one');
    await one.quiet();
    one.choose({ ...its, mode: 'ask' });
    expect(placesOf(one.thread)).toEqual([work.folder, work.folder, work.folder]);

    one.choose({});
    one.set({ worktree: true });
    one.say('say two');
    await one.quiet();
    const worktree = one.session().cwd!;
    expect(worktree).not.toBe(work.folder);
    const added = join(work.folder, 'added');
    await mkdir(added);
    slash({ threadId: one.thread, agent: claude.provider.id, name: 'add-dir', text: added }, scope);
    await settles(() => expect(one.session().addDirs).toEqual([added]));

    one.choose(its);
    expect(placesOf(one.thread)).toEqual([worktree, worktree, worktree]);
    one.say('say three', its);
    await one.quiet();
    expect(sessionIn(one.thread)).toMatchObject({ cwd: worktree, addDirs: [added], settings: inMode(codex.provider, 'ask') });
    expect(toldTo(work.agents)).toContain(`"cwd":${JSON.stringify(worktree)}`);

    // From there on it has a place of its own
    one.set({ worktree: false });
    one.say('say four');
    await one.quiet();
    expect([one.session().cwd, sessionIn(one.thread).cwd]).toEqual([work.folder, worktree]);
  });

  it('begins in the folder that another was given, also where none was known as that was chosen', async () => {
    const { id: thread } = transact(() => threadCommands.create({ topic: 'From the board', instructions: '' }));
    for (const { provider } of AGENTS) choose({ threadId: thread, agent: provider.id, mode: 'ask' }, scope);
    const folder = join(work.folder, 'other');
    await mkdir(folder);
    slash({ threadId: thread, agent: claude.provider.id, name: 'set-dir', text: folder }, scope);
    await settles(() => expect(findSession(thread, claude.provider.id)!.cwd).toBe(folder));
    expect(agentViews.chosen({ threadId: thread, ...its }).folder).toBe(folder);
    send({ threadId: thread, ...its, text: 'say one' }, scope);
    await quietIn(thread);
    expect(sessionIn(thread).cwd).toBe(folder);
  });

  it('asks for a folder where another was to, and no second time once it was stopped as it did', async () => {
    rememberFolder(work.folder);
    // A command begins the thread, and no turn
    const { threadId: thread } = slash({ agent: claude.provider.id, pickFolder: true, name: 'of-a-flow', text: '' }, scope);
    send({ threadId: thread, ...its, text: 'say one' }, scope);
    expect((await askedIn(thread)).request.kind).toBe('folder');
    stop({ threadId: thread });
    send({ threadId: thread, ...its, text: 'say two' }, scope);
    expect(await quietIn(thread)).toMatchObject({ state: 'done' });
    expect(sessionIn(thread).cwd).toBe(work.folder);
  });

  it('may use the folders that it was given itself, and none that was taken from it', async () => {
    const one = chatWith(work, claude.provider);
    const [theirs, own] = [join(work.folder, 'theirs'), join(work.folder, 'own')];
    for (const folder of [theirs, own]) await mkdir(folder);
    const add = async (agent: string, folder: string) => {
      slash({ threadId: one.thread, agent, name: 'add-dir', text: folder }, scope);
      await settles(() => expect(findSession(one.thread, agent)?.addDirs).toContain(folder));
    };
    await add(claude.provider.id, theirs);
    await add(its.agent, own);
    const allowed = () => agentViews.sessions({ threadId: one.thread }).find(({ agent }) => agent === its.agent)!.addDirs;
    expect(allowed()).toEqual([theirs, own]);
    revoke({ threadId: one.thread, ...its, grant: theirs });
    expect(allowed()).toEqual([own]);
    one.say('say one');
    await one.quiet();
    one.say('say two', its);
    await one.quiet();
    expect(allowed()).toEqual([own]);
  });
});

it.each([
  ['plan', 'plan'],
  ['auto', 'auto'],
  // To have this one do everything unasked is for the user to say
  ['everything', 'edits'],
])('is in the mode of the same name for another agent of the thread, but for the one that asks for nothing: %s', (mode, its) => {
  const one = chatWith(work, claude.provider);
  one.work(mode);
  const made = transact(() => sessionFor(one.thread, codex.provider.id));
  expect(modeNow(sessionsOf(one.thread).find(({ id }) => id === made)!)?.id).toBe(its);
});

it.each([
  ['ask', 'ask'],
  ['everything', 'edits'],
])('is what a plan is to be carried out in for another agent of the thread too, but where that asks for nothing: %s', (mode, its) => {
  const one = chatWith(work, claude.provider);
  one.work(mode);
  one.work('plan');
  const made = transact(() => sessionFor(one.thread, codex.provider.id));
  expect(modeNow(sessionById(made)!)?.id).toBe('plan');
  expect(modeAfterPlanning(sessionById(made)!)?.id).toBe(its);
});

it('is a folder of its own for a thread that is started in one', async () => {
  const { threadId } = send({ text: 'say hello', agent: claude.provider.id, folder: work.folder }, scope);
  await quietIn(threadId);
  expect(findSession(threadId, claude.provider.id)).toMatchObject({ cwd: work.folder });
  expect(shownIn(threadId)).toEqual(['user: say hello', 'assistant: hello']);
});

describe('a session', () => {
  const session = (over: Partial<AgentSession>) =>
    ({ provider: claude.provider.id, settings: {}, cwd: '/work', ref: 'abc', ...over }) as AgentSession;

  it('goes into a worktree and out of it as a turn starts, once it is set to', () => {
    const wants = { settings: { worktree: true } };
    expect(movedByWorktree(session({}))).toEqual({});
    expect(movedByWorktree(session(wants))).toEqual({ ref: undefined });
    const inWorktree = { cwd: '/work/.worktree', worktreeOf: '/work' };
    expect(movedByWorktree(session({ ...wants, ...inWorktree }))).toEqual({});
    expect(movedByWorktree(session(inWorktree))).toEqual({ cwd: '/work', worktreeOf: undefined, ref: undefined });
  });

  it('is still set to a worktree once it is in one, and makes no second', async () => {
    const one = chatWith(work, claude.provider, { worktree: true });
    const given = async () => (await inputOf(one.session())).settings();
    expect(await given()).toMatchObject({ worktree: true });
    transact(() => changeSession(one.session().id, { worktreeOf: '/work' }));
    expect(await given()).toMatchObject({ worktree: false });
    expect(settingsNow(one.session())).toMatchObject({ worktree: true });
  });

  it('asks nothing on the way to a goal', () => {
    const goal = { text: 'it works', state: 'active', turns: 1 } as const;
    expect(modeNow(session({ goal }))).toMatchObject({ id: claude.provider.towardsGoal, unasked: true });
    expect(modeNow(session({ goal: { ...goal, state: 'paused' } }))).toMatchObject({ id: 'edits' });
  });
});
