// A turn in a thread, whichever agent takes it: what it leaves there, what waits for it, how it is stopped and how it
// fails. The agents are the fakes, each a real process.
import { describe, expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { send } from '#features/agents/be/agents.ts';
import { fork } from '#features/agents/be/fork.ts';
import { unqueue } from '#features/agents/be/messages.ts';
import { changeSession, changeTurn, turnById } from '#features/agents/be/repository.ts';
import { slash } from '#features/agents/be/slash.ts';
import { endAllTurns, endTurn, isHeld, settleTurns } from '#features/agents/be/turn.ts';
import { agentsUnderWay } from '#features/agents/be/under-way.ts';
import { transact } from '#generated/ears.ts';
import { chatPage } from '#features/threads/be/chat-page.ts';
import { threadQueries } from '#features/threads/be/repository/index.ts';
import { settingsOf } from '#generated/settings.ts';
import { agentsAtWork, toldTo } from './_support/agents-at-work.ts';
import { AGENTS, chatWith, inThread, permit, quietIn, reply, restartApp, scope, toldToFlows } from './_support/chats.ts';
import { put, tidyIn } from './_support/named-programs.ts';

const work = agentsAtWork();

describe.each(AGENTS.map((agent) => ({ name: agent.provider.name, ...agent })))('$name', ({ provider, free, strict, refusal }) => {
  const chat = (settings: Record<string, unknown> = free) => chatWith(work, provider, settings);
  /** Waits until the thread shows this line */
  const shows = (of: ReturnType<typeof chat>, line: string) => settles(() => expect(of.shown()).toContain(line));

  describe('a turn', () => {
    it('leaves its reply, and says what it used', async () => {
      const one = chat();
      const { messageId } = one.say('think how hard then read notes.txt then say done with it');
      expect(await one.quiet()).toMatchObject({
        state: 'done',
        message: messageId,
        requests: [],
        ref: expect.stringMatching(/./),
        // Its model was asked twice: with the message, and with what came of the tool
        usage: { input: 200, output: 5, cacheRead: 40, reasoning: 2 },
        startedAt: expect.any(Number),
        endedAt: expect.any(Number),
      });
      expect(one.shown()).toEqual(['user: think how hard then read notes.txt then say done with it', 'assistant: [ok] done with it']);
      const [, answered] = threadQueries.messages(one.thread);
      expect(answered).toMatchObject({ id: one.turns()[0].reply, responseTimestamp: expect.any(Number) });
      expect(answered.blocks!.map(({ type, props }) => [type, props.state])).toEqual([
        ['thinking', 'done'],
        ['tool-activity', 'done'],
      ]);
      expect(one.session()).toMatchObject({ ref: expect.stringMatching(/./), model: expect.stringMatching(/./), cwd: work.folder });
    });

    it('goes on with the session of the one before it', async () => {
      const one = chat();
      one.say('say one');
      await one.quiet();
      one.say('recall');
      await one.quiet();
      expect(one.shown().at(-1)).toBe('assistant: I was told: say one | recall');
    });

    it('calls a skill of its own by the name in a message, also right after a change of agents, and still knows the talk before that', async () => {
      await put(tidyIn(work.folder));
      const one = chat();
      one.say('say tides', { agent: AGENTS.find((agent) => agent.provider !== provider)!.provider.id });
      await one.quiet();
      // As the editor writes it, which keeps each sign from being taken for Markdown's
      for (const text of ['/tidy rules Sweep the floor & tides then say \\*done\\*', 'rules tides']) {
        one.say(text);
        await one.quiet();
      }
      expect(one.shown().slice(2)).toEqual([
        'user: /tidy rules Sweep the floor & tides then say \\*done\\*',
        'assistant: My rules: Sweep the floor, tides\n\n*done*',
        'user: rules tides',
        'assistant: My rules: tides',
      ]);
    });

    it('says in the thread that the agent starts over, where it no longer has its session', async () => {
      const one = chat();
      one.say('say one');
      await one.quiet();
      transact(() => changeSession(one.session().id, { ref: '11111111-2222-4333-8444-555555555555' }));
      one.say('say two');
      await one.quiet();
      expect(one.shown().slice(2)).toEqual([
        'user: say two',
        `system: ⚠️ ${provider.name} no longer has its session, so it starts a new one here and is given the conversation so far.`,
        'assistant: two',
      ]);
      expect(toldTo(work.agents)).toMatch(/You go on with a conversation the user had before.*say one/);
    });

    it('is told to the flows as it starts, as it asks and as it ends', async () => {
      const one = chat(strict);
      const told = await toldToFlows(async () => {
        one.say('run make it');
        permit(await one.asked());
        await one.quiet();
      });
      const of = { threadId: one.thread, turnId: one.turns()[0].id, agent: provider.id };
      expect(told.map(({ name, payload }) => [name, payload])).toEqual([
        ['agent.turn.started', of],
        ['agent.turn.asked', { ...of, request: 'permission' }],
        ['agent.turn.ended', { ...of, outcome: 'done' }],
      ]);
    });

    it('fails with why, said below what it had said', async () => {
      const one = chat();
      one.say('say hello then fail the model is overloaded');
      const error = refusal('the model is overloaded');
      expect(await one.quiet()).toMatchObject({ state: 'failed', error });
      expect(one.shown().at(-1)).toBe(`assistant: hello\n\n⚠️ ${error}`);
    });

    it('fails with how to get the agent where it is not there, and leaves the thread to the next message', async () => {
      const one = chat();
      const program = `${work.folder}/nothing-here`;
      settingsOf('agents').set({ path: ['agents', provider.id], value: { program } });
      one.say('say hello');
      const { error } = await one.quiet();
      expect(error).toContain(program);
      expect(one.shown()).toEqual(['user: say hello', `assistant: ⚠️ ${error}`]);

      const { paths } = work.agents;
      settingsOf('agents').set({ path: ['agents', provider.id], value: { program: paths[provider.id as keyof typeof paths] } });
      one.say('say hello');
      expect(await one.quiet()).toMatchObject({ state: 'done' });
    });

    it('has a tool it never spoke of again end as the turn did', async () => {
      const one = chat(strict);
      one.say('run make it then say done');
      await one.asked();
      expect(one.shown()[1]).toBe('assistant: [running]');
      one.stop();
      await one.quiet();
      expect(one.shown()[1]).toBe('assistant: [stopped]');
    });
  });

  describe('a turn of which nothing comes for now', () => {
    /** What the chat is told of that */
    const delayOf = (of: ReturnType<typeof chat>) => chatPage(of.thread, 10)!.turn!.delay;
    const again = (of: ReturnType<typeof chat>) => settles(() => expect(delayOf(of)).toMatchObject({ kind: 'retry', status: 529 }));

    it('says why until something does', async () => {
      const one = chat();
      one.say('again 529 then wait answer then say hello then wait end');
      await again(one);
      work.agents.release('answer');
      await shows(one, 'assistant: hello');
      expect(delayOf(one)).toBeUndefined();
      work.agents.release('end');
      expect(await one.quiet()).toMatchObject({ state: 'done' });
    });

    it.each<[how: string, end: (of: ReturnType<typeof chat>) => unknown, state: string]>([
      ['fails', () => work.agents.release('answer'), 'failed'],
      ['is stopped', (one) => one.stop(), 'stopped'],
      ['was under way as the app closed', () => restartApp(work), 'failed'],
    ])('says it no longer once it %s', async (_, end, state) => {
      const one = chat();
      one.say('again 529 then wait answer then fail it is still overloaded');
      await again(one);
      await end(one);
      expect(await one.quiet()).toMatchObject({ state });
      expect(delayOf(one)).toBeUndefined();
    });
  });

  describe('a message sent while a turn is under way', () => {
    it('waits for it, and goes next', async () => {
      const one = chat();
      one.say('wait go then say one');
      one.say('say two');
      expect(one.shown()).toEqual(['user: wait go then say one', 'user: (queued) say two']);
      expect(one.turns().map(({ state }) => state)).toEqual(['running', 'queued']);
      work.agents.release('go');
      await one.quiet();
      expect(one.shown()).toEqual(['user: wait go then say one', 'assistant: one', 'user: say two', 'assistant: two']);
    });

    it('takes the place of one that waits already', async () => {
      const one = chat();
      one.say('wait go then say one');
      one.say('say two');
      one.say('say three');
      work.agents.release('go');
      await one.quiet();
      expect(one.shown()).toEqual([
        'user: wait go then say one',
        'user: (cancelled) say two',
        'assistant: one',
        'user: say three',
        'assistant: three',
      ]);
      expect(toldTo(work.agents)).not.toContain('say two');
    });

    it('can be taken back until it goes', async () => {
      const one = chat();
      const first = one.say('wait go then say one');
      const second = one.say('say two');
      unqueue(second, scope);
      expect(() => unqueue(first, scope)).toThrow(expect.objectContaining({ kind: 'under-way' }));
      work.agents.release('go');
      await one.quiet();
      expect(one.shown()).toEqual(['user: wait go then say one', 'user: (cancelled) say two', 'assistant: one']);
      expect(one.turns()).toHaveLength(1);
    });

    it('goes also when the turn fails', async () => {
      const one = chat();
      one.say('wait go then fail the model is overloaded');
      one.say('say two');
      work.agents.release('go');
      await one.quiet();
      expect(one.shown().at(-1)).toBe('assistant: two');
    });
  });

  describe('a turn that is stopped', () => {
    it('keeps what it said, and takes back the message that waits', async () => {
      const one = chat();
      one.say('say hello then wait for-ever then say goodbye');
      one.say('say two');
      await shows(one, 'assistant: hello');
      one.stop();
      expect(one.turns()).toMatchObject([{ state: 'stopped' }]);
      expect(await one.quiet()).toMatchObject({ state: 'stopped', endedAt: expect.any(Number) });
      expect(one.shown()).toEqual(['user: say hello then wait for-ever then say goodbye', 'assistant: hello', 'user: (cancelled) say two']);
    });

    it('is over before a message sent after it goes', async () => {
      const one = chat();
      one.say('say hello then wait for-ever');
      await shows(one, 'assistant: hello');
      one.stop();
      one.say('recall');
      expect(one.shown().at(-1)).toBe('user: (queued) recall');
      await one.quiet();
      expect(one.shown().at(-1)).toBe('assistant: I was told: say hello then wait for-ever | recall');
    });

    it('is never started where it is stopped at once', async () => {
      const one = chat();
      one.say('say hello');
      one.stop();
      expect(await one.quiet()).toMatchObject({ state: 'stopped' });
      expect(one.shown()).toEqual(['user: say hello']);
      expect(toldTo(work.agents)).not.toContain('say hello');
    });

    it('is left alone where there is none', async () => {
      const one = chat();
      one.stop();
      one.say('say hello');
      await one.quiet();
      one.stop();
      expect(one.turns()).toMatchObject([{ state: 'done' }]);
    });
  });

  describe('a thread taken from its turn', () => {
    it('is written no more', async () => {
      const one = chat();
      one.say('say hello then wait for-ever then say goodbye');
      await shows(one, 'assistant: hello');
      const over = endTurn(one.thread);
      expect(isHeld(one.thread)).toBe(false);
      await over;
      expect(one.turns()).toMatchObject([{ state: 'running' }]);
      expect(one.shown().at(-1)).toBe('assistant: hello');
    });
  });

  describe('the app closing', () => {
    it('has a turn under way fail, with what it said and why, once the app is there again', async () => {
      const one = chat();
      one.say('say hello then read notes.txt then wait for-ever');
      one.say('say two');
      await shows(one, 'assistant: [ok] hello');
      await restartApp(work);
      expect(one.turns()).toMatchObject([{ state: 'failed', error: 'apack was restarted before this was done' }]);
      expect(one.shown()).toEqual([
        'user: say hello then read notes.txt then wait for-ever',
        'assistant: [ok] hello\n\n⚠️ apack was restarted before this was done',
        'user: (cancelled) say two',
      ]);
      expect(threadQueries.messages(one.thread)[1].blocks![0].props).toMatchObject({ state: 'error' });
      one.say('say here again');
      expect(await one.quiet()).toMatchObject({ state: 'done' });
    });

    it('leaves what waits for the user waiting, and the answer goes to a turn that takes it up', async () => {
      const one = chat(strict);
      one.say('run make it then say done');
      await one.asked();
      await restartApp(work);
      expect(one.turns()).toMatchObject([{ state: 'waiting' }]);

      permit(await one.asked());
      expect(one.turns()).toMatchObject([{ state: 'stopped' }, { state: 'running' }]);
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.shown().slice(0, 3)).toEqual(['user: run make it then say done', 'assistant: [stopped]', 'asked: ✓ Approved — make it']);
      expect(toldTo(work.agents)).toContain('They allow it');
    });

    it('ends a turn that the user had stopped, and that had not stopped yet', async () => {
      const one = chat();
      one.say('say hello then read notes.txt then wait for-ever');
      await shows(one, 'assistant: [ok] hello');
      one.stop();
      await restartApp(work);
      expect(one.turns()).toMatchObject([{ state: 'stopped', endedAt: expect.any(Number) }]);
      expect(threadQueries.messages(one.thread)[1].blocks![0].props).toMatchObject({ state: 'done' });
    });

    it('fails a turn that waits for a secret, which is not kept', async () => {
      const one = chat();
      one.say('wait for-ever');
      await settles(() => expect(one.turns()).toMatchObject([{ state: 'running' }]));
      endAllTurns();
      const [{ id }] = one.turns();
      transact(() => changeTurn(id, { state: 'waiting', requests: [{ id: 'r1', kind: 'input', messageId: id, blockId: id }] }));
      expect(agentsUnderWay(), 'and says beforehand that it would').toEqual([`${provider.name} in “A chat”`]);
      settleTurns();
      expect(turnById(id)).toMatchObject({ state: 'failed', requests: [] });
    });
  });

  describe('the folder a turn runs in', () => {
    /** A thread that is started with this said in it, by a user who wants to choose the folder */
    const startedWith = (text: string) => inThread(send({ agent: provider.id, text, pickFolder: true }, scope).threadId, provider);

    it('is asked for where the user wants to choose it', async () => {
      const one = startedWith('say hello');
      const asked = await one.asked();
      expect(asked.request.kind).toBe('folder');
      expect(toldTo(work.agents)).not.toContain('say hello');

      reply(asked, { kind: 'folder', path: work.folder });
      await one.quiet();
      expect(one.shown()).toEqual(['user: say hello', `asked: Selected: ${work.folder}`, 'assistant: hello']);
      expect(one.turns()).toMatchObject([{ state: 'done' }]);
      expect(one.session().cwd).toBe(work.folder);
    });

    it('is asked for with the first thing said, also where a command was typed before it', async () => {
      const { threadId } = slash({ agent: provider.id, name: 'model', text: '', pickFolder: true }, scope);
      const one = inThread(threadId, provider);
      one.say('say hello');
      expect((await one.asked()).request.kind).toBe('folder');
    });

    it('is asked for in a copy of the thread too, where nobody was asked for it yet', async () => {
      settingsOf('code').set({ path: ['defaultBaseDirectory'], value: work.folder });
      const typed = slash({ agent: provider.id, name: 'model', text: '', pickFolder: true }, scope);
      const copy = inThread(fork(typed, scope).threadId, provider);
      await quietIn(copy.thread);
      copy.say('say hello');
      await settles(() => expect(copy.turns()).toMatchObject([{ state: expect.stringMatching(/waiting|done/) }]));
      expect(copy.turns()).toMatchObject([{ state: 'waiting' }]);
      expect((await copy.asked()).request.kind).toBe('folder');
    });

    it('is asked for no more once the user says something else, where the app has one to work in', async () => {
      settingsOf('code').set({ path: ['defaultBaseDirectory'], value: work.folder });
      const one = startedWith('say hello');
      await one.asked();
      one.say('say two');
      await one.quiet();
      expect(one.shown()).toEqual(['user: say hello', 'asked: Canceled — Folder', 'user: say two', 'assistant: two']);
      expect(one.turns()).toMatchObject([{ state: 'stopped' }, { state: 'done' }]);
    });
  });
});
