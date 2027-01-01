// What an agent asks the user in a thread, and what each answer comes to: whichever agent it is.
import { rm } from 'node:fs/promises';
import * as path from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { revoke, send } from '#features/agents/be/agents.ts';
import { stop } from '#features/agents/be/messages.ts';
import { addTurn, changeSession, changeTurn, sessionById, turnById } from '#features/agents/be/repository.ts';
import { findOpenRequest, putRequest, settleRequest, type AskedOfUser } from '#features/agents/be/requests.ts';
import { settleTurns } from '#features/agents/be/turn.ts';
import { agentViews } from '#features/agents/be/views.ts';
import { cliService } from '#features/code/be/services/cli.ts';
import type { PlanArtifactContent } from '#features/threads/be/types.ts';
import { shortened } from '#features/threads/one-line.ts';
import { query, transact } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { threadQueries } from '#features/threads/be/repository/index.ts';
import { agentsAtWork, inMode, toldTo } from './_support/agents-at-work.ts';
import { AGENTS, askedIn, chatWith, permit, quietIn, readsLate, reply, restartApp, scope, shownIn, type Chat } from './_support/chats.ts';
import { put } from './_support/named-programs.ts';

const work = agentsAtWork();

/** The plans of a thread, in the order they were made */
const planContentsOf = (thread: IdOf) =>
  query
    .of('Artifact')
    .where('thread', thread)
    .all(['content'])
    .map(({ content }) => content as PlanArtifactContent);
/** The mode a thread's agent is in, by its id */
const modeOf = (threadId: IdOf) => agentViews.chosen({ threadId }).mode;
/** How far each of them is */
const plansOf = (thread: IdOf) => planContentsOf(thread).map(({ notes, status }) => `${notes}: ${status}`);

/** Every request that is open, in the order it was asked, once there are as many */
const allAsked = (of: Chat, count: number) =>
  settles(() => {
    const open = of.turns().at(-1)!.requests;
    expect(open).toHaveLength(count);
    return open.map(({ messageId, blockId }) => findOpenRequest(messageId, blockId)!);
  });

/** What a thread shows of what was asked in it */
const askedLines = (of: Chat) => of.shown().filter((line) => line.startsWith('asked'));

/** A turn of which nothing runs, the user having said no */
const over = { state: 'stopped', requests: [], endedAt: expect.any(Number) };

describe.each(AGENTS.map((agent) => ({ name: agent.provider.name, ...agent })))('$name', ({ provider, free, strict }) => {
  const chat = (settings: Record<string, unknown> = strict) => chatWith(work, provider, settings);

  describe('a permission', () => {
    it('is asked in a message of its own, and what comes after it is said below', async () => {
      const one = chat();
      one.say('run make it then say done');
      const asked = await one.asked();
      expect(one.turns()).toMatchObject([{ state: 'waiting' }]);
      permit(asked);
      expect(one.turns()).toMatchObject([{ state: 'running', requests: [] }]);
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.shown()).toEqual(['user: run make it then say done', 'assistant: [ok]', 'asked: ✓ Approved — make it', 'assistant: done']);
    });

    it('that is not given ends the turn, and takes back the message that waits', async () => {
      const one = chat();
      one.say('run make it then say done');
      const asked = await one.asked();
      permit(asked, false);
      expect(await one.quiet()).toMatchObject({ state: 'stopped' });
      expect(one.shown()).toEqual(['user: run make it then say done', 'assistant: [denied]', 'asked: ✗ Denied — make it']);
    });

    it('is asked for each of several tools at once, and each is answered on its own', async () => {
      const one = chat();
      one.say('run one & two then say done');
      const [first, second] = await allAsked(one, 2);
      permit(second);
      expect(one.turns()).toMatchObject([{ state: 'waiting', requests: [{ blockId: first.open.blockId }] }]);
      permit(first);
      await one.quiet();
      expect(one.shown()).toEqual([
        'user: run one & two then say done',
        'assistant: [ok]',
        'asked: ✓ Approved — one',
        'assistant: [ok]',
        'asked: ✓ Approved — two',
        'assistant: done',
      ]);
    });

    it('that is not given to one takes back what is asked for the others', async () => {
      const one = chat();
      one.say('run one & two then say done');
      const [first] = await allAsked(one, 2);
      permit(first, false);
      await one.quiet();
      expect(one.shown().slice(1)).toEqual([
        'assistant: [denied]',
        'asked: ✗ Denied — one',
        'assistant: [stopped]',
        'asked: Canceled — two',
      ]);
    });

    it('is asked for an agent that it started, and said to be for that', async () => {
      const one = chat();
      one.say('delegate run make it then say done');
      const asked = await one.asked();
      expect(asked.request).toMatchObject({ title: expect.stringMatching(/\ban agent .+ started\b/i), about: 'make it' });
      permit(asked);
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.shown().at(-1)).toMatch(/done$/);
    });

    it('is asked for whatever the thread is set to, where no setting gives it', async () => {
      const one = chat(inMode(provider, 'everything'));
      one.say('run make it & dangerously make it then say done');
      permit(await one.asked());
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(askedLines(one)).toEqual(['asked: ✓ Approved — dangerously make it']);
    });

    it('is asked for no more once it is given, over a restart of the app', async () => {
      const one = chat();
      one.say('run make it then say done');
      await one.asked();
      await restartApp(work);
      permit(await one.asked());
      const { id } = one.turns()[1];
      expect(await one.quiet()).toMatchObject({ id, state: 'done' });
      expect(toldTo(work.agents)).toContain('waited for the user to allow this');
    });

    it('that is not given after a restart of the app ends the turn', async () => {
      const one = chat();
      one.say('run make it then say done');
      await one.asked();
      await restartApp(work);
      permit(await one.asked(), false);
      expect(one.turns()).toMatchObject([over]);
      expect(one.shown()).toEqual(['user: run make it then say done', 'assistant: [denied]', 'asked: ✗ Denied — make it']);
    });
  });

  describe('something said in place of an answer', () => {
    it('takes back what was asked, and goes next', async () => {
      const one = chat();
      one.say('run make it then say done');
      await one.asked();
      one.say('recall');
      expect(one.shown().slice(1)).toEqual(['assistant: [running]', 'asked: Canceled — make it', 'user: (queued) recall']);
      await one.quiet();
      expect(one.shown().slice(1)).toEqual([
        'assistant: [stopped]',
        'asked: Canceled — make it',
        'user: recall',
        'assistant: I was told: run make it then say done | recall',
      ]);
      expect(one.turns()).toMatchObject([{ state: 'stopped' }, { state: 'done' }]);
    });

    it('comes too soon for a plan that is still being made, which is not carried on with then', async () => {
      const one = chat();
      one.say('wait go then plan a house then say built', { mode: 'plan' });
      one.say('say something else');
      work.agents.release('go');
      await one.quiet();
      expect(one.shown()).toEqual([
        'user: wait go then plan a house then say built',
        'asked: Canceled — Plan',
        'user: say something else',
        'assistant: something else',
      ]);
      expect(plansOf(one.thread)).toEqual(['a house: draft']);
    });
  });

  describe('an answer', () => {
    it('that comes too late is refused, and does nothing', async () => {
      const one = chat();
      one.say('run make it then say done');
      const asked = await one.asked();
      one.stop();
      await one.quiet();
      const before = one.shown();
      expect(() => permit(asked)).toThrow(expect.objectContaining({ kind: 'gone' }));
      expect(one.shown()).toEqual(before);
    });

    it('to something else is refused, and leaves the question open', async () => {
      const one = chat();
      one.say('run make it then say done');
      const asked = await one.asked();
      for (const response of [
        { kind: 'plan', decision: 'approve' },
        { kind: 'permission', choice: 'whatever' },
      ] as const) {
        expect(() => reply(asked, response)).toThrow(expect.objectContaining({ kind: 'invalid' }));
      }
      expect(one.turns()).toMatchObject([{ state: 'waiting' }]);
      permit(asked);
      expect(await one.quiet()).toMatchObject({ state: 'done' });
    });
  });

  it('what a server wants of the user is no question yet: the chat says that it was asked and told no, and goes on', async () => {
    const one = chat(free);
    one.say('use mcp__asker__wants {} then say done');
    expect(await one.quiet()).toMatchObject({ state: 'done', requests: [] });
    const asked = `asker, a server that ${provider.name} uses, asked for something that the chat can't ask you yet`;
    expect(one.shown()).toEqual([
      'user: use mcp__asker__wants {} then say done',
      'assistant: [ok] done',
      `system: ⚠️ ${asked}, and was told no: Which name?`,
    ]);
  });

  describe('a question', () => {
    it('is answered by an option', async () => {
      const one = chat();
      one.say('ask Which colour? red, blue');
      const asked = await one.asked();
      if (asked.request.kind !== 'question') throw new Error(`It asks for ${asked.request.kind}`);
      const [{ id }] = asked.request.questions;
      reply(asked, { kind: 'question', answers: { [id]: { selected: ['blue'] } } });
      await one.quiet();
      expect(one.shown().slice(-2)).toEqual([expect.stringMatching(/^asked: Answered — /), 'assistant: You chose blue.']);
    });

    it('is closed where the agent goes on without the answer', async () => {
      const one = chat();
      one.say('wonder Which colour? red, blue then say blue it is');
      const asked = await one.asked();
      work.agents.release('wonder');
      await one.quiet();
      expect(one.shown().slice(-2)).toEqual([expect.stringMatching(/^asked: Canceled — /), 'assistant: blue it is']);
      const { props } = query.ids(asked.open.blockId).ofType('Block').first(['props'])!;
      expect(props).toMatchObject({ closed: true });
    });

    it('is still the user s to answer where the thread is set to ask nothing', async () => {
      const one = chat();
      one.say('ask Which colour? red, blue');
      await one.asked();
      one.work('everything');
      expect(one.turns()).toMatchObject([{ state: 'waiting' }]);
    });

    it('answered after a restart of the app is told in words', async () => {
      const one = chat();
      one.say('ask Which colour? red, blue');
      await one.asked();
      await restartApp(work);
      const asked = await one.asked();
      if (asked.request.kind !== 'question') throw new Error(`It asks for ${asked.request.kind}`);
      reply(asked, { kind: 'question', answers: { [asked.request.questions[0].id]: { selected: ['blue'], words: 'but dark' } } });
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(toldTo(work.agents)).toMatch(/The user answered what you asked:.*Which colour\?.*blue, but dark/);
    });
  });

  describe('a plan', () => {
    const planned = async (text = 'plan # A house then say built') => {
      const one = chat(free);
      one.say(text, { mode: 'plan' });
      return { one, asked: await one.asked() };
    };

    it('is kept, and carried out in the same turn once it is approved', async () => {
      const elsewhere = chat(free);
      elsewhere.say('say hello', { mode: 'plan' });
      await elsewhere.quiet();
      const { one, asked } = await planned();
      expect(plansOf(one.thread)).toEqual(['# A house: draft']);
      reply(asked, { kind: 'plan', decision: 'approve' });
      expect(plansOf(one.thread)).toEqual(['# A house: approved']);
      expect(modeOf(one.thread)).not.toBe('plan');
      expect(modeOf(elsewhere.thread)).toBe('plan');
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.turns()).toHaveLength(1);
      expect(one.shown()).toEqual(['user: plan # A house then say built', 'asked: ✓ Approved — Plan', 'assistant: built']);
    });

    it('keeps the branch it was made on, and the pull request of that, once it is answered', async ({ onTestFinished }) => {
      onTestFinished(() => {
        vi.restoreAllMocks();
      });
      vi.spyOn(cliService.git, 'readCurrentBranch').mockResolvedValue('houses');
      vi.spyOn(cliService.github, 'findPRForBranch').mockResolvedValue({ number: 7 } as never);
      const { one, asked } = await planned();
      const madeOn = { branch: 'houses', prNumber: '7' };
      await settles(() => expect(planContentsOf(one.thread)).toMatchObject([{ ...madeOn, status: 'draft' }]));
      reply(asked, { kind: 'plan', decision: 'approve' });
      expect(planContentsOf(one.thread)).toMatchObject([{ ...madeOn, status: 'approved' }]);
      await one.quiet();
    });

    it('is made again as the user says', async () => {
      const { one, asked } = await planned();
      reply(asked, { kind: 'plan', decision: 'revise', words: 'plan # A shed then say built smaller' });
      const second = await one.asked();
      expect(plansOf(one.thread)).toEqual(['# A house: rejected', '# A shed: draft']);
      expect(modeOf(one.thread)).toBe('plan');
      reply(second, { kind: 'plan', decision: 'approve' });
      await one.quiet();
      expect(one.shown().at(-1)).toBe('assistant: built smaller');
    });

    it('that is turned down ends the turn, and the thread goes on planning', async () => {
      const { one, asked } = await planned();
      reply(asked, { kind: 'plan', decision: 'deny' });
      expect(await one.quiet()).toMatchObject({ state: 'stopped' });
      expect(plansOf(one.thread)).toEqual(['# A house: rejected']);
      expect(modeOf(one.thread)).toBe('plan');
      expect(one.shown().at(-1)).toBe('asked: ✗ Denied — Plan');
    });

    describe('is carried out', () => {
      const NEEDS_LEAVE = 'plan # A house then run make it then say built';
      /** Whether it asks before it runs what is in the plan, which it does in the mode for that alone */
      const asksLeave = async (one: Chat) => {
        const asked = await settles(() => {
          if (one.turns().at(-1)!.endedAt) return undefined;
          const [open] = one.turns().at(-1)!.requests;
          if (!open) throw new Error('It is neither over nor asks anything');
          return findOpenRequest(open.messageId, open.blockId);
        });
        if (asked) permit(asked);
        expect(await one.quiet()).toMatchObject({ state: 'done' });
        expect(one.shown().at(-1)).toMatch(/built$/);
        return asked?.request.kind === 'permission';
      };

      it('in the mode its thread was in before it planned, also over a restart of the app', async () => {
        const one = chat(inMode(provider, 'ask'));
        one.say('plan # A house then say built', { mode: 'plan' });
        expect((await one.asked()).request).toMatchObject({ kind: 'plan', mode: 'ask' });
        await restartApp(work);
        reply(await one.asked(), { kind: 'plan', decision: 'approve' });
        expect(modeOf(one.thread)).toBe('ask');
        expect(await one.quiet()).toMatchObject({ state: 'done' });

        // It was in that one the whole time since, and is again before the next
        one.say(NEEDS_LEAVE, { mode: 'plan' });
        reply(await one.asked(), { kind: 'plan', decision: 'approve' });
        expect(await asksLeave(one)).toBe(true);
      });

      it.each([
        ['new threads start in', 'ask', 'ask'],
        ['it is in with nothing chosen, where new threads start planning', 'plan', 'edits'],
      ])('in the one %s, for a thread that has planned from the start', async (_, ofNewThreads, meant) => {
        settingsOf('agents').set({ path: ['agents', provider.id, 'mode'], value: ofNewThreads });
        const { threadId } = send({ agent: provider.id, mode: 'plan', text: 'plan # A house', folder: work.folder }, scope);
        expect((await askedIn(threadId)).request).toMatchObject({ kind: 'plan', mode: meant });
        stop({ threadId });
        await quietIn(threadId);
      });

      it('in the one that is chosen as it is approved, here or in a thread of its own', async () => {
        for (const [mode, asks] of [
          ['ask', true],
          ['everything', false],
        ] as const) {
          const one = chat(strict);
          one.say(NEEDS_LEAVE, { mode: 'plan' });
          reply(await one.asked(), { kind: 'plan', decision: 'approve', mode });
          expect(modeOf(one.thread)).toBe(mode);
          expect(await asksLeave(one)).toBe(asks);
        }
        // The thread that made it is as it was before that, for nothing of it is done there
        const one = chat(strict);
        one.say('plan # A house then say built', { mode: 'plan' });
        const { threadId } = reply(await one.asked(), { kind: 'plan', decision: 'approve-afresh', mode: 'everything' });
        expect([modeOf(threadId!), modeOf(one.thread)]).toEqual(['everything', 'ask']);
        await quietIn(threadId!);
      });

      it('in the one its thread was put in while it waited, where none is chosen', async () => {
        const one = chat(strict);
        one.say(NEEDS_LEAVE, { mode: 'plan' });
        const asked = await one.asked();
        one.work('everything');
        reply(asked, { kind: 'plan', decision: 'approve' });
        expect(modeOf(one.thread)).toBe('everything');
        expect(await asksLeave(one)).toBe(false);
      });

      it('in that one as well where it is changed first, which is planned like the one before', async () => {
        const one = chat(strict);
        one.say('plan # A house then say built', { mode: 'plan' });
        const asked = await one.asked();
        one.work('edits');
        reply(asked, { kind: 'plan', decision: 'revise', words: 'plan # A shed then say built smaller' });
        expect(modeOf(one.thread)).toBe('plan');
        const second = await one.asked();
        expect(second.request).toMatchObject({ kind: 'plan', mode: 'edits' });
        reply(second, { kind: 'plan', decision: 'approve' });
        expect(modeOf(one.thread)).toBe('edits');
        expect(await one.quiet()).toMatchObject({ state: 'done' });
        expect(plansOf(one.thread)).toEqual(['# A house: rejected', '# A shed: approved']);
      });

      it('in no mode that plans, and in none that its agent does not have', async () => {
        const { one, asked } = await planned();
        for (const mode of ['plan', 'nonsense']) {
          const inIt = () => reply(asked, { kind: 'plan', decision: 'approve', mode });
          expect(inIt).toThrow(expect.objectContaining({ kind: 'invalid', message: expect.stringContaining(mode) }));
        }
        expect(one.turns()).toMatchObject([{ state: 'waiting' }]);
        expect(plansOf(one.thread)).toEqual(['# A house: draft']);
        reply(asked, { kind: 'plan', decision: 'approve' });
        expect(await one.quiet()).toMatchObject({ state: 'done' });
      });
    });

    it('can be carried out afresh, in a thread of its own that knows nothing else', async () => {
      const { one, asked } = await planned();
      const { threadId } = reply(asked, { kind: 'plan', decision: 'approve-afresh' });
      expect(await one.quiet()).toMatchObject({ state: 'stopped' });
      expect(plansOf(one.thread)).toEqual(['# A house: approved']);
      expect(threadQueries.byId(threadId!)).toMatchObject({ topic: 'A house', agent: provider.id });
      const turn = await quietIn(threadId!);
      expect(turn).toMatchObject({ state: 'done' });
      expect(sessionById(turn.session)).toMatchObject({ cwd: work.folder, settings: one.session().settings });
      expect(shownIn(threadId!)[0]).toBe('user: Implement the following plan:\n\n# A house');
    });

    it.each([
      ['approve', 'The user approved the plan you made', 'edits'],
      ['revise', 'The user wants the plan you made changed', 'plan'],
    ] as const)('answered after a restart of the app goes to a turn that takes it up: %s', async (decision, words, mode) => {
      const { one } = await planned();
      await restartApp(work);
      reply(await askedIn(one.thread), { kind: 'plan', decision, words: 'smaller', ...(decision === 'approve' && { mode }) });
      expect(modeOf(one.thread)).toBe(mode);
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(toldTo(work.agents)).toContain(words);
    });

    it('is still what it is to make once another answer is taken up after a restart of the app', async () => {
      const { one } = await planned('ask Which colour? red, blue');
      await restartApp(work);
      const asked = await one.asked();
      if (asked.request.kind !== 'question') throw new Error(`It asks for ${asked.request.kind}`);
      reply(asked, { kind: 'question', answers: { [asked.request.questions[0].id]: { selected: ['blue'] } } });
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(modeOf(one.thread)).toBe('plan');
    });

    it('that is turned down after a restart of the app ends the turn', async () => {
      const { one } = await planned();
      await restartApp(work);
      reply(await askedIn(one.thread), { kind: 'plan', decision: 'deny' });
      expect(one.turns()).toMatchObject([over]);
      expect(plansOf(one.thread)).toEqual(['# A house: rejected']);
    });

    it('can be carried out afresh after a restart of the app, which ends the turn that made it', async () => {
      const { one } = await planned();
      await restartApp(work);
      const { threadId } = reply(await askedIn(one.thread), { kind: 'plan', decision: 'approve-afresh' });
      expect(one.turns()).toMatchObject([over]);
      expect(await quietIn(threadId!)).toMatchObject({ state: 'done' });
    });
  });
});

it('a plan that Claude Code made by itself is changed in a turn that plans, where the app was restarted before the answer', async () => {
  const [{ provider }] = AGENTS;
  const one = chatWith(work, provider, { permissionMode: 'acceptEdits' });
  one.say('use EnterPlanMode {} then plan # A house then say built');
  await one.asked();
  await restartApp(work);
  reply(await one.asked(), { kind: 'plan', decision: 'revise', words: 'plan # A shed then say built' });
  const { request } = await one.asked();
  expect(request).toMatchObject({ kind: 'plan' });
  expect([one.turns(), modeOf(one.thread)]).toMatchObject([[{ state: 'stopped' }, { state: 'waiting' }], 'plan']);
});

describe('what is open once the thread is set to ask for as little as its agent can', () => {
  it.each([
    { ...AGENTS[0], left: ['dangerously two'], since: 'its settings alone had it ask for the other' },
    { ...AGENTS[1], left: ['one', 'dangerously two'], since: 'its reviewer decides on what it asks from then on' },
  ])('stays the user s to answer, $provider.name: $left, since $since', async ({ provider, strict, left }) => {
    const one = chatWith(work, provider, strict);
    one.say('run one & dangerously two then run three then say done');
    await allAsked(one, 2);
    one.work('everything');
    const open = await allAsked(one, left.length);
    expect(open.map(({ request }) => 'about' in request && request.about)).toEqual(left);
    for (const asked of open) permit(asked);
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    expect(askedLines(one)).toEqual(['asked: ✓ Approved — one', 'asked: ✓ Approved — dangerously two']);
    expect(one.shown().at(-1)).toBe('assistant: [ok] done');
  });

  it('is no command of several parts, which Claude Code would not ask about any more either', async () => {
    const [{ provider, strict }] = AGENTS;
    const one = chatWith(work, provider, strict);
    one.say('run sleep 1; make it then say done');
    await one.asked();
    one.work('everything');
    expect(one.turns()).toMatchObject([{ state: 'running' }]);
    expect(await one.quiet()).toMatchObject({ state: 'done' });
  });

  /** Puts a chat in the mode that asks for nothing while it asks something, which it did before it reads of that */
  async function askedTooEarly() {
    const [{ provider, strict }] = AGENTS;
    const read = readsLate(provider);
    const one = chatWith(work, provider, strict);
    one.say('wait go then run make it then say done');
    await settles(() => expect(toldTo(work.agents)).toContain('wait go'));
    one.work('everything');
    work.agents.release('go');
    const asked = await one.asked();
    await read();
    return { one, asked };
  }
  /** Keeps Claude Code from that mode, as a company may */
  const forbid = () =>
    put({ [path.join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: { permissions: { disableBypassPermissionsMode: 'disable' } } });

  it('is not what Claude Code asked before it read of that, once it goes by it', async () => {
    const { one } = await askedTooEarly();
    expect(one.turns()).not.toMatchObject([{ state: 'waiting' }]);
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    expect(askedLines(one)).toEqual(['asked: ✓ Approved — make it']);
  });

  it('is that too where it may not go by it', async () => {
    await forbid();
    const { one, asked } = await askedTooEarly();
    expect(one.shown()).toContainEqual(expect.stringMatching(/^system: ⚠️ Claude Code can't work in “Everything” here/));
    expect(one.turns()).toMatchObject([{ state: 'waiting' }]);
    permit(asked, false);
    expect(await one.quiet()).toMatchObject({ state: 'stopped' });
  });

  it('is all of it where the thread is set to anything else', async () => {
    const [{ provider, strict }] = AGENTS;
    const one = chatWith(work, provider, strict);
    one.say('write a.txt one then write b.txt two then say done');
    const asked = await one.asked();
    expect(asked.request).toMatchObject({ about: path.join(work.folder, 'a.txt') });
    one.work('edits');
    expect(one.turns()).toMatchObject([{ state: 'waiting' }]);
    permit(asked);
    // The second edit is one it was told to take by then
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    expect(askedLines(one)).toHaveLength(1);
  });

  it('is all of it where the thread was set to that before, and its agent can not go by it for its goal', async () => {
    const [{ provider }] = AGENTS;
    await forbid();
    const one = chatWith(work, provider, inMode(provider, 'everything'));
    transact(() => changeSession(one.session().id, { goal: { text: 'It is made', state: 'active', turns: 0 } }));
    one.say('run make it then say GOAL_MET');
    const asked = await one.asked();
    expect(asked.request).toMatchObject({ bySettings: true });
    one.set({ effort: 'low' });
    expect(one.turns()).toMatchObject([{ state: 'waiting' }]);
    permit(asked);
    expect(await one.quiet()).toMatchObject({ state: 'done' });
  });
});

describe('what is read and fetched', () => {
  const [{ provider }] = AGENTS;
  const [ask, edits] = ['default', 'acceptEdits'].map((permissionMode) => ({ permissionMode }));
  /** Allows it for the rest of the thread */
  const permitAll = (asked: AskedOfUser) => {
    if (asked.request.kind !== 'permission') throw new Error(`It asks for ${asked.request.kind}`);
    return reply(asked, { kind: 'permission', choice: asked.request.choices.find(({ grants }) => grants)!.id });
  };
  const SITE = ['https://example.com/a', 'https://example.com/b'];

  it.each([
    ['Ask', ask],
    ['Edits', edits],
  ])('is asked about where it is a site, or outside the folder, once where the thread allows it: %s', async (_, settings) => {
    const one = chatWith(work, provider, settings);
    one.say(`read notes.txt then fetch ${SITE.join(' & ')} then fetch ${SITE[0]} then read ../else.txt then say done`);
    const [first, second] = await allAsked(one, 2);
    expect([first, second].map(({ request }) => 'about' in request && request.about)).toEqual(SITE);
    // One page of a site is as good as another
    permitAll(second);
    const outside = path.join(work.folder, '../else.txt');
    const asked = await settles(async () => {
      const now = await one.asked();
      expect(now.request).toMatchObject({ about: outside });
      return now;
    });
    permitAll(asked);
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    expect(askedLines(one)).toEqual([...SITE, outside].map((about) => `asked: ✓ Approved — ${shortened(about, 60)}`));

    one.say(`fetch ${SITE[1]} then read ../another.txt then say done again`);
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    expect(askedLines(one)).toHaveLength(3);
  });

  it('is asked about in every thread that was not allowed it, and again once it was taken back', async () => {
    const one = chatWith(work, provider, edits);
    one.say(`fetch ${SITE[0]} then say done`);
    permitAll(await one.asked());
    await one.quiet();
    const other = chatWith(work, provider, edits);
    other.say(`fetch ${SITE[0]} then say done`);
    permit(await other.asked(), false);
    await other.quiet();

    expect(one.session().allowedTools).toEqual(['WebFetch(domain:example.com)']);
    revoke({ threadId: one.thread, agent: provider.id, grant: 'WebFetch(domain:example.com)' });
    one.say(`fetch ${SITE[0]} then say done`);
    permit(await one.asked());
    await one.quiet();
    expect(one.session().allowedTools).toEqual([]);
  });

  it('is asked about for each site by itself', async () => {
    const one = chatWith(work, provider, edits);
    one.say(`fetch ${SITE[0]} & https://example.org then say done`);
    const [first] = await allAsked(one, 2);
    permitAll(first);
    const [left] = await allAsked(one, 1);
    expect(left.request).toMatchObject({ about: 'https://example.org' });
    permit(left);
    expect(await one.quiet()).toMatchObject({ state: 'done' });
  });

  it('is not asked about again in the thread that was allowed it, whatever signs are in it', async () => {
    const one = chatWith(work, provider, edits);
    one.say(String.raw`run make \(it\) then say done`);
    permitAll(await one.asked());
    await one.quiet();
    one.say(String.raw`run make \(it\) then say done again`);
    await settles(() => expect(one.turns().at(-1)!.state).not.toBe('running'));
    expect(one.turns()).toMatchObject([{ state: 'done' }, { state: 'done' }]);
  });

  it('is allowed for the thread over a restart of the app, whichever turn asked for it', async () => {
    const one = chatWith(work, provider, edits);
    one.say(`fetch ${SITE[0]} then say done`);
    await one.asked();
    await restartApp(work);
    permitAll(await one.asked());
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    one.say(`fetch ${SITE[1]} then say done again`);
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    expect(askedLines(one)).toHaveLength(1);
  });

  it('opens the folder of a file it is to write, and that alone', async () => {
    const one = chatWith(work, provider, edits);
    const folder = path.join(path.dirname(work.folder), `${path.basename(work.folder)}-else`);
    onTestFinished(() => rm(folder, { recursive: true, force: true }));
    one.say(`write ${folder}/a.txt one then write ${folder}/b.txt two then say done`);
    permitAll(await one.asked());
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    expect(one.session()).toMatchObject({ addDirs: [folder], allowedTools: [] });
    expect(askedLines(one)).toHaveLength(1);
  });
});

it('says how many questions it has where they are several, as the block shows each', () => {
  const one = chatWith(work, AGENTS[0].provider);
  const asked = (...questions: string[]) =>
    transact(() => {
      const id = addTurn({ thread: one.thread, session: one.session().id, state: 'waiting', requests: [] });
      const request = { kind: 'question' as const, questions: questions.map((question) => ({ id: question, question, options: [] })) };
      const { messageId } = putRequest(turnById(id)!, 'ask-1', request);
      return query.ids(messageId).ofType('Message').first(['text'])!.text;
    });
  expect(asked('Which colour?')).toBe('Which colour?');
  expect(asked('Which colour?', 'How big?')).toBe('The agent has 2 questions');
});

describe('a secret', () => {
  const [{ provider }] = AGENTS;
  const field = { label: 'Key', required: true };
  /** A turn that waits for the user to type two things, one of them a secret */
  const waiting = () => {
    const one = chatWith(work, provider);
    const turn = transact(() => {
      const id = addTurn({ thread: one.thread, session: one.session().id, state: 'waiting', requests: [] });
      const request = {
        kind: 'input' as const,
        title: 'Sign in',
        fields: [
          { ...field, id: 'name' },
          { ...field, id: 'key', secret: true },
        ],
      };
      changeTurn(id, { requests: [putRequest(turnById(id)!, 'ask-1', request)] });
      return id;
    });
    const [open] = turnById(turn)!.requests;
    return { one, turn, open, props: () => query.ids(open.blockId).ofType('Block').first(['props'])!.props };
  };

  it('is kept nowhere', () => {
    const { turn, open, props } = waiting();
    transact(() => settleRequest(turnById(turn)!, open, { kind: 'input', values: { name: 'me', key: 'hunter2' } }));
    expect(props()).toMatchObject({ closed: true, answer: { kind: 'input', values: { name: 'me' } } });
    expect(JSON.stringify(query.of('Message').all()) + JSON.stringify(props())).not.toContain('hunter2');
  });

  it('reaches the agent that asked for it, with what else was filled in, and is in no row then either', async () => {
    const { provider } = AGENTS.find(({ provider: { id } }) => id === 'codex')!;
    const one = chatWith(work, provider);
    one.say('confide The key to the harbour');
    const asked = await one.asked();
    expect(asked.request).toMatchObject({ kind: 'input', fields: [{ label: 'The key to the harbour', secret: true }, { id: 'where' }] });
    reply(asked, { kind: 'input', values: { secret: 'hunter2', where: 'The south' } });
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    expect(one.shown().at(-1)).toBe('assistant: I was given: secret, where');
    expect(toldTo(work.agents)).toMatch(/hunter2.*The south/s);
    expect(JSON.stringify([query.of('Message').all(), query.of('Block').all(), query.of('Turn').all()])).not.toContain('hunter2');
  });

  it('is asked for no more once the app was restarted, since only the agent that asked could be told it', () => {
    const { turn, props } = waiting();
    settleTurns();
    expect(turnById(turn)).toMatchObject({ state: 'failed', requests: [], error: expect.stringContaining('restarted') });
    expect(props()).toMatchObject({ closed: true });
  });
});
