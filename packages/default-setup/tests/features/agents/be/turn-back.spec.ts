// Taking a thread back to an earlier message: what is left of the thread and of its files, and what its agent remembers.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { addSession, addTurn, changeSession } from '#features/agents/be/repository.ts';
import { revert, summarize } from '#features/agents/be/turn-back.ts';
import { transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { threadQueries, chatCommands } from '#features/threads/be/repository/index.ts';
import { agentsAtWork, toldTo } from './_support/agents-at-work.ts';
import { AGENTS, chatWith, failing, namesLate, restartApp, scope, slowly, toldToFlows } from './_support/chats.ts';

const work = agentsAtWork();

describe.each(AGENTS.map((agent) => ({ name: agent.provider.name, ...agent })))('$name', ({ provider, free, refusal }) => {
  const chat = () => {
    const one = chatWith(work, provider, free);
    const { thread, say, quiet } = one;
    return {
      ...one,
      /** Says things one after another, and answers the message each is */
      async converse(...texts: string[]): Promise<IdOf[]> {
        const messages: IdOf[] = [];
        for (const text of texts) {
          messages.push(say(text).messageId);
          await quiet();
        }
        return messages;
      },
      revert: (messageId: IdOf, restoreFiles?: boolean) => revert({ threadId: thread, messageId, restoreFiles }, scope),
      summarize: (messageId: IdOf) => summarize({ threadId: thread, messageId }, scope),
      /** What its agent remembers it was told */
      async recalled(): Promise<string> {
        say('recall');
        await quiet();
        return one.shown().at(-1)!;
      },
      hidden: () => threadQueries.messages(thread).flatMap(({ compacted, text }) => (compacted ? [text] : [])),
    };
  };

  describe('a revert', () => {
    it('takes a message off the thread and all after it, which its agent forgets', async () => {
      const one = chat();
      const [, second] = await one.converse('say one', 'say two', 'say three');
      one.revert(second);
      expect(one.shown()).toEqual(['user: say one', 'assistant: one']);
      expect(one.turns()).toMatchObject([{ state: 'done' }]);
      expect(await one.recalled()).toBe('assistant: I was told: say one | recall');
    });

    it('may be done again before the agent has taken a turn', async () => {
      const one = chat();
      const [, second, third] = await one.converse('say one', 'say two', 'say three');
      one.revert(third);
      one.revert(second);
      expect(await one.recalled()).toBe('assistant: I was told: say one | recall');
    });

    it('to the first message leaves an agent that knows nothing', async () => {
      const one = chat();
      const [first] = await one.converse('say one', 'say two');
      one.revert(first);
      expect(one.shown()).toEqual([]);
      expect(await one.recalled()).toBe('assistant: I was told: recall');
    });

    it('is done again over what was said since', async () => {
      const one = chat();
      const [, second] = await one.converse('say one', 'say two');
      one.revert(second);
      const [, third] = await one.converse('say one and a half', 'say three');
      one.revert(third);
      expect(await one.recalled()).toBe('assistant: I was told: say one | say one and a half | recall');
    });

    it('ends the turn under way, and what is said meanwhile goes once it is over', async () => {
      const one = chat();
      await one.converse('say one');
      const { messageId } = one.say('say two then wait for-ever');
      await settles(() => expect(one.shown()).toContain('assistant: two'));
      one.revert(messageId);
      one.say('recall');
      expect(one.shown()).toEqual(['user: say one', 'assistant: one', 'user: (queued) recall']);
      await one.quiet();
      expect(one.shown().slice(2)).toEqual(['user: recall', 'assistant: I was told: say one | recall']);
    });

    it('keeps what is said while the agent is at it for after', async () => {
      const one = chat();
      const [, second] = await one.converse('say one', 'say two');
      const goOn = slowly(provider, 'fork');
      one.revert(second);
      one.say('say here');
      await settles(() => expect(one.turns()).toMatchObject([{}, { state: 'running' }]));
      one.say('recall');
      expect(one.shown().at(-1)).toBe('user: (queued) recall');
      goOn();
      await one.quiet();
      expect(one.shown().at(-1)).toBe('assistant: I was told: say one | say here | recall');
    });

    it('is left to the next turn where the app closes while the agent is at it', async () => {
      const one = chat();
      const [, second] = await one.converse('say one', 'say two');
      one.revert(second);
      const { promise, reject } = Promise.withResolvers<never>();
      const fork = vi.spyOn(provider, 'fork').mockReturnValueOnce(promise);
      onTestFinished(() => fork.mockRestore());
      one.say('say three');
      await settles(() => expect(fork).toHaveBeenCalled());
      const restarted = restartApp(work);
      reject(new Error('It is gone'));
      await restarted;
      const lost = ['user: say three', 'assistant: ⚠️ apack was restarted before this was done'];
      expect(one.shown()).toEqual(['user: say one', 'assistant: one', ...lost]);
      expect(await one.recalled()).toBe('assistant: I was told: say one | recall');
    });

    it('takes back what waits to be said, too', async () => {
      const one = chat();
      const { messageId } = one.say('wait for-ever');
      one.say('say next');
      one.revert(messageId);
      await one.quiet().catch(() => {});
      expect([one.shown(), one.turns()]).toEqual([[], []]);
    });

    it('takes back a message the agent has no name for yet', async () => {
      const one = chat();
      await one.converse('say one');
      const { release } = namesLate(provider);
      const { messageId } = one.say('say two then wait for-ever');
      await settles(() => expect(one.shown()).toContain('assistant: two'));
      one.revert(messageId);
      release();
      await one.quiet();
      expect(await one.recalled()).toBe('assistant: I was told: say one | recall');
    });

    it.each([
      ['can not follow', 'It lost its notes', ' It lost its notes'],
      ['has nothing left of', undefined, ''],
    ])('that the agent %s has it start again, told what is left', async (_, why, said) => {
      const one = chat();
      const [, second] = await one.converse('say one', 'say two');
      const { ref } = one.session();
      failing(provider, why);
      one.revert(second);
      await one.converse('say three');
      expect(one.session().ref).not.toBe(ref);
      expect(one.shown().slice(2)).toEqual([
        'user: say three',
        `system: ⚠️ Couldn't take ${provider.name}'s session back, so it starts a new one and is given the messages left here.${said}`,
        'assistant: three',
      ]);
      expect(toldTo(work.agents)).toMatch(/You go on with a conversation the user had before.*say one/);
    });

    it('takes back a goal that was set since, and leaves one from before', async () => {
      const one = chat();
      const [first, second] = await one.converse('say one', 'say two');
      const [before] = one.turns();
      transact(() => changeSession(one.session().id, { goal: { text: 'All of it', state: 'reached', turns: 1, first: before.id } }));
      one.revert(second);
      expect(one.session().goal).toMatchObject({ text: 'All of it' });
      one.revert(first);
      expect(one.session().goal).toBeUndefined();
    });

    it('is refused for a message the thread has no more', async () => {
      const one = chat();
      const [, second] = await one.converse('say one', 'say two');
      one.revert(second);
      expect(() => one.revert(second)).toThrow('This message is no longer in the thread');
      expect(one.shown()).toEqual(['user: say one', 'assistant: one']);
    });

    it('is told to the flows', async () => {
      const one = chat();
      const [, second] = await one.converse('say one', 'say two');
      const told = await toldToFlows(async () => one.revert(second));
      expect(told).toMatchObject([
        {
          name: 'thread.revert',
          payload: { threadId: one.thread, messageId: second, kind: 'revert', deletedMessageIds: [second, {}] },
        },
      ]);
    });
  });

  describe('the files', () => {
    it('stay as they are, or go back where the user asks for it and the agent can', async () => {
      const file = join(work.folder, 'notes.txt');
      await writeFile(file, 'before');
      const one = chat();
      const [, second, third] = await one.converse('say one', 'write notes.txt then', 'write notes.txt now');
      one.revert(third);
      await one.quiet();
      expect(await readFile(file, 'utf8')).toBe('now\n');

      one.revert(second, true);
      one.say('recall');
      expect(one.shown().at(-1)).toBe('user: (queued) recall');
      await one.quiet();
      expect(one.shown().at(-1)).toBe('assistant: I was told: say one | recall');
      const kept = provider.rewindFiles !== undefined;
      expect(await readFile(file, 'utf8')).toBe(kept ? 'before' : 'now\n');
      const why = `system: ⚠️ Couldn't restore the files. ${provider.name} doesn't keep copies of them.`;
      expect(one.shown().includes(why)).toBe(!kept);
    });
  });

  describe('a summary', () => {
    it('takes the place of what was said from a message on, and leaves what was said before', async () => {
      const one = chat();
      const [, second] = await one.converse('say one', 'say two', 'say three');
      one.summarize(second);
      await one.quiet();
      expect(one.turns().at(-1)).toMatchObject({ state: 'done', compacts: true, compactsFrom: second });
      expect(one.shown().at(-1)).toBe('marker: two');
      expect(one.hidden()).toEqual(['say two', 'two', 'say three', 'three']);
      expect(toldTo(work.agents)).toContain('<message>\\nsay two\\n</message>');

      expect(await one.recalled()).toBe('assistant: I was told: say one | recall');
      expect(toldTo(work.agents)).toContain('(A summary of what was said here)\\ntwo');
    });

    it('of all that was said is all its agent then knows of it', async () => {
      const one = chat();
      const [first] = await one.converse('say one', 'say two');
      one.summarize(first);
      await one.quiet();
      expect(one.hidden()).toHaveLength(4);
      expect(await one.recalled()).toBe('assistant: I was told: recall');
      expect(toldTo(work.agents)).toMatch(/You go on with a conversation the user had before.*\(A summary of what was said here\)\\none/);
    });

    it('ends the turn under way, and is of what that did by then', async () => {
      const one = chat();
      await one.converse('say one');
      const { messageId } = one.say('say two then wait for-ever');
      await settles(() => expect(one.shown()).toContain('assistant: two'));
      const goOn = slowly(provider, 'start');
      one.summarize(messageId);
      await settles(() => expect(one.turns()).toMatchObject([{}, { state: 'stopped' }, { state: 'running', compacts: true }]));
      one.stop();
      goOn();
      expect(await one.quiet()).toMatchObject({ state: 'stopped' });
    });

    it('that is stopped hides nothing, and that it was asked for is forgotten', async () => {
      const one = chat();
      const [, second] = await one.converse('say one', 'say two');
      const goOn = slowly(provider, 'start');
      one.summarize(second);
      await settles(() => expect(one.turns().at(-1)).toMatchObject({ state: 'running', compacts: true }));
      one.stop();
      goOn();
      expect(await one.quiet()).toMatchObject({ state: 'stopped' });
      expect([one.shown().at(-1), one.hidden()]).toEqual(['assistant: two', []]);
      expect(await one.recalled()).toBe('assistant: I was told: say one | say two | recall');
    });

    it('that fails says why, hides nothing and is forgotten', async () => {
      const one = chat();
      const [, second] = await one.converse('say one', 'say two then fail at it');
      one.summarize(second);
      expect(await one.quiet()).toMatchObject({ state: 'failed', compacts: true });
      expect([one.shown().at(-1), one.hidden()]).toEqual([`system: ⚠️ ${refusal('at it')}`, []]);
      expect(await one.recalled()).toBe('assistant: I was told: say one | say two then fail at it | recall');
    });

    it('is asked of the agent that answered, and not of another that only shortened its own session since', async () => {
      const one = chat();
      const [, second] = await one.converse('say one', 'say two');
      transact(() => {
        const another = AGENTS.find((agent) => agent.provider !== provider)!.provider.id;
        const session = addSession({ thread: one.thread, provider: another });
        addTurn({ thread: one.thread, session, state: 'done', requests: [], compacts: true, ref: 'c', startedAt: 1, endedAt: 2 });
      });
      one.summarize(second);
      expect(await one.quiet()).toMatchObject({ session: one.session().id, state: 'done', compactsFrom: second });
    });

    it('is refused where no agent has answered since', async () => {
      const one = chat();
      await one.converse('say one');
      const { id } = transact(() => chatCommands.addMessage({ threadId: one.thread, text: '/status', sender: 'user', isCommand: true }));
      expect(() => one.summarize(id)).toThrow('Nothing to summarize');
      expect(one.turns()).toHaveLength(1);
    });

    it('is taken back by a revert to before it, which shows what it hid and has it told again', async () => {
      const one = chat();
      const [, second, third] = await one.converse('say one', 'say two', 'say three');
      one.summarize(second);
      await one.quiet();
      one.revert(third);
      expect([one.shown().slice(2), one.hidden()]).toEqual([['user: say two', 'assistant: two'], []]);
      expect(await one.recalled()).toBe('assistant: I was told: say one | recall');
      expect(toldTo(work.agents)).toMatch(/this was said here without you:.*say two/);
    });
  });
});
