// What an agent is set to in a thread, and the folder it works in: what the next turn goes by, whichever agent it is.
import { describe, expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { send, sessionFor } from '#features/agents/be/agents.ts';
import { changeSession, findSession, sessionsOf } from '#features/agents/be/repository.ts';
import { inputOf } from '#features/agents/be/session-input.ts';
import { movedByWorktree, settingsNow } from '#features/agents/be/session-settings.ts';
import { settingsOf } from '#features/agents/be/settings-schema.ts';
import type { AgentSession } from '#features/agents/entities.ts';
import { transact } from '#generated/ears.ts';
import { agentsAtWork, toldTo } from './_support/agents-at-work.ts';
import { AGENTS, chatWith, permit, quietIn, scope, shownIn } from './_support/chats.ts';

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
      one.set(provider.bypass);
      await settles(() => expect(toldTo(work.agents)).toMatch(/set_permission_mode|turn\/settings\/update/));
      work.agents.release('go');
      await one.quiet();
      expect(one.shown()).toEqual(['user: wait go then run make it then say done', 'assistant: [ok] done']);
    });

    it('is said not to hold in it where the agent does not take it, with why, and said once', async () => {
      const { forget } = work.needsFakes();
      for (const request of ['set_permission_mode', 'turn/settings/update']) forget(request);
      const one = await underWay();
      one.set(provider.bypass);
      const said = expect.stringMatching(new RegExp(`^system: ⚠️ ${provider.name} goes on in this turn as it was set before: \\w`));
      await settles(() => expect(one.shown()).toContainEqual(said));
      one.set({ model: 'another' });
      work.agents.release('go');
      permit(await one.asked());
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.shown().filter((line) => line.startsWith('system:'))).toEqual([said]);
      one.say('run make it then say done');
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.shown().at(-1)).toBe('assistant: [ok] done');
    });
  });
});

it('is one session for each agent of a thread, made as it is first needed, for the folder the last one works in', () => {
  const one = chatWith(work, claude.provider);
  expect(findSession(one.thread, codex.provider.id)).toBeUndefined();
  const made = transact(() => sessionFor(one.thread, codex.provider.id));
  expect(transact(() => sessionFor(one.thread, codex.provider.id))).toBe(made);
  expect(sessionsOf(one.thread)).toHaveLength(2);
  expect(findSession(one.thread, codex.provider.id)).toMatchObject({ cwd: work.folder, settings: {} });
});

it('is a folder of its own for a thread that is started in one', async () => {
  const { threadId } = send({ text: 'say hello', agent: claude.provider.id, plan: false, folder: work.folder }, scope);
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
    expect(settingsNow(session({ goal }))).toMatchObject(claude.provider.towardsGoal!);
    expect(settingsNow(session({ goal: { ...goal, state: 'paused' } }))).not.toMatchObject(claude.provider.towardsGoal!);
  });
});
