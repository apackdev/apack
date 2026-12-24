// How full a session is: kept as its agent says it, and told to the thread as it fills.
import { expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { noteWindow } from '#features/agents/be/context-window.ts';
import { removeThreadRows } from '#features/agents/be/repository.ts';
import { formatTokens } from '#features/agents/words.ts';
import { transact } from '#generated/ears.ts';
import { threadQueries, threadCommands } from '#features/threads/be/repository/index.ts';
import { agentsAtWork } from './_support/agents-at-work.ts';
import { AGENTS, chatWith } from './_support/chats.ts';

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

it.each(AGENTS.map(({ provider }) => [provider.name, provider] as const))('is kept after each turn of %s', async (_, provider) => {
  const one = chatWith(work, provider);
  one.say('say hello');
  await one.quiet();
  await settles(() => expect(one.session().window).toMatchObject({ max: 200_000, tokens: expect.any(Number) }));
});
