// How full a session is: kept as its agent says it, and told to the thread as it fills.
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { noteWindow } from '#features/agents/be/context-window.ts';
import { removeThreadRows } from '#features/agents/be/repository.ts';
import { revert } from '#features/agents/be/turn-back.ts';
import type { ContextWindow } from '#features/agents/be/types.ts';
import { formatTokens } from '#features/agents/words.ts';
import { transact } from '#generated/ears.ts';
import { threadQueries, threadCommands } from '#features/threads/be/repository/index.ts';
import { agentsAtWork } from './_support/agents-at-work.ts';
import { AGENTS, chatWith, scope } from './_support/chats.ts';

const work = agentsAtWork();
const [claude] = AGENTS;

const window = (percentage: number) => ({ tokens: percentage * 2000, max: 200_000, percentage });

it('is told once for each share it reaches, and from the start again once it is shortened or new', () => {
  const one = chatWith(work, claude.provider);
  const told = (percentage: number) => {
    const before = one.shown().length;
    noteWindow(one.session().id, window(percentage));
    return one.shown().slice(before);
  };
  expect(told(10)).toEqual([]);
  expect(told(26)).toEqual([`system: Context window is 26% full (${formatTokens(52_000)} / ${formatTokens(200_000)} tokens).`]);
  expect(told(40)).toEqual([]);
  expect(told(76)).toEqual([`system: Context window is 76% full (${formatTokens(152_000)} / ${formatTokens(200_000)} tokens).`]);
  expect(told(91)).toEqual([
    `system: Context window is 91% full (${formatTokens(182_000)} / ${formatTokens(200_000)} tokens). Type /compact to shorten the conversation, or start a new thread.`,
  ]);
  expect(told(95)).toEqual([]);
  expect(told(5)).toEqual([]);
  expect(told(30)).toHaveLength(1);
  const notes = threadQueries.messages(one.thread).map(({ blocks }) => blocks![0].props.variant);
  expect(notes).toEqual(['info', 'warning', 'error', 'info']);
});

it('is said of a session that is gone by then to no one', () => {
  const one = chatWith(work, claude.provider);
  const { id } = one.session();
  transact(() => {
    removeThreadRows(one.thread);
    threadCommands.delete(one.thread);
  });
  expect(() => noteWindow(id, window(30))).not.toThrow();
});

describe('where the agent says it late', () => {
  /** A chat whose agent says after each turn how full the session is, once it is let */
  function chat() {
    const answers: Array<(window: ContextWindow) => void> = [];
    const spy = vi.spyOn(claude.provider, 'readWindow').mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    onTestFinished(() => void spy.mockRestore());
    const one = chatWith(work, claude.provider);
    return {
      ...one,
      /** Has something said and done, after which the agent is asked. Answers the message */
      async does(text: string) {
        const asked = answers.length + 1;
        const { messageId } = one.say(text);
        await one.quiet();
        await settles(() => expect(answers).toHaveLength(asked));
        return messageId;
      },
      /** Has it answer one of the questions, the first being 0 */
      async answers(question: number, percentage: number) {
        answers[question](window(percentage));
        await new Promise((resolve) => setImmediate(resolve));
      },
      percentage: () => one.session().window?.percentage,
    };
  }

  it('is what it answers to the last question, and not to one before that, which it answers after it', async () => {
    const one = chat();
    for (const text of ['say one', 'say two']) await one.does(text);
    await one.answers(1, 5);
    await one.answers(0, 91);
    expect(one.percentage()).toBe(5);
    expect(one.shown().join('\n')).not.toContain('91% full');
  });

  it.each([
    ['that is still to be forgotten', undefined],
    ['the session goes on without it', 'wait for-ever'],
  ])('is not with what was taken back since, where %s', async (_, next) => {
    const one = chat();
    await one.does('say one');
    await one.answers(0, 5);
    const messageId = await one.does('say two');
    const { ref } = one.session();
    revert({ threadId: one.thread, messageId }, scope);
    if (next) {
      one.say(next);
      await settles(() => expect(one.session().ref).not.toContain(ref));
    }
    await one.answers(1, 91);
    expect(one.percentage()).toBe(next ? undefined : 5);
    expect(one.shown().join('\n')).not.toContain('91% full');
    one.stop();
    await one.quiet();
  });
});

it.each(AGENTS.map(({ provider }) => [provider.name, provider] as const))('is kept after each turn of %s', async (_, provider) => {
  const one = chatWith(work, provider);
  one.say('say hello');
  await one.quiet();
  await settles(() => expect(one.session().window).toMatchObject({ max: 200_000, tokens: expect.any(Number) }));
});
