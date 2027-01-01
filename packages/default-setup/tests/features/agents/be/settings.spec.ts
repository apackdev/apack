// What an agent is set to in a thread, and the folder it works in: what the next turn goes by, whichever agent it is.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { send, sessionFor } from '#features/agents/be/agents.ts';
import { claudeCode } from '#features/agents/be/providers/claude-code/index.ts';
import { changeSession, findSession, sessionById, sessionsOf } from '#features/agents/be/repository.ts';
import { inputOf } from '#features/agents/be/session-input.ts';
import { modeAfterPlanning, modeNow, movedByWorktree, settingsNow } from '#features/agents/be/session-settings.ts';
import { refusalOfChange, settingsOf } from '#features/agents/be/settings-schema.ts';
import type { AgentSession } from '#features/agents/entities.ts';
import { transact } from '#generated/ears.ts';
import { agentsAtWork, inMode, toldTo } from './_support/agents-at-work.ts';
import { AGENTS, chatWith, permit, quietIn, reply, scope, shownIn } from './_support/chats.ts';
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
    expect(one.shown()).toContainEqual(expect.stringMatching(/^system: ⚠️ Claude Code: Auto mode can't check actions in this session\./));
    expect(modeNow(one.session())?.id).toBe('auto');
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

it('is one session for each agent of a thread, made as it is first needed, for the folder the last one works in', () => {
  const one = chatWith(work, claude.provider);
  expect(findSession(one.thread, codex.provider.id)).toBeUndefined();
  const made = transact(() => sessionFor(one.thread, codex.provider.id));
  expect(transact(() => sessionFor(one.thread, codex.provider.id))).toBe(made);
  expect(sessionsOf(one.thread)).toHaveLength(2);
  expect(findSession(one.thread, codex.provider.id)).toMatchObject({ cwd: work.folder, settings: inMode(codex.provider, 'edits') });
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
