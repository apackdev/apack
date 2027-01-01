// What an agent is told that was said in a thread without it, and what else it is told that its user did not type.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { send } from '#features/agents/be/agents.ts';
import { addSession, addTurn, sessionById, turnById } from '#features/agents/be/repository.ts';
import { toldBefore } from '#features/agents/be/said.ts';
import { createSummary } from '#features/agents/be/summary.ts';
import type { Turn } from '#features/agents/entities.ts';
import { transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { threadCommands, chatCommands } from '#features/threads/be/repository/index.ts';
import { agentsAtWork } from './_support/agents-at-work.ts';
import { AGENTS, chatWith, quietIn, reply, scope, shownIn, type Chat } from './_support/chats.ts';

const work = agentsAtWork();

/** A thread two agents have a session of */
function thread() {
  const id = transact(() => threadCommands.create({ topic: 'A chat', instructions: '' }).id);
  const [one, other] = transact(() => ['claude-code', 'codex'].map((provider) => addSession({ thread: id, provider, ref: 'a session' })));
  const add = (session: IdOf, over: Partial<Turn> = {}) =>
    addTurn({ thread: id, session, state: 'done', requests: [], ref: 'a turn', endedAt: 1, ...over });
  const say = (sender: 'user' | 'assistant' | 'system', text: string, over = {}) =>
    chatCommands.addMessage({ threadId: id, text, sender, ...over });
  return {
    one,
    other,
    say: (...message: Parameters<typeof say>) => transact(() => say(...message)),
    /** What the user told an agent, which is answered, and what it answered */
    turn: (session: IdOf, text: string, over: Partial<Turn> = {}): IdOf =>
      transact(() => {
        const turn = add(session, over);
        const { id: message } = say('user', text, { turn });
        say('assistant', `${text}!`, { turn });
        return message;
      }),
    /** What an agent shortened its session to, or what was said from a message on */
    summary(session: IdOf, text: string, compactsFrom?: IdOf): void {
      const turn = transact(() => add(session, { ref: undefined, compacts: true, compactsFrom }));
      const summary = createSummary(turnById(turn)!, 'An agent');
      summary.say(text, 'all of it');
      summary.end({ outcome: 'done' });
    },
    /** What an agent is told above what the user says to it next */
    told(session: IdOf, over: { ref?: undefined } = {}) {
      const next = turnById(transact(() => add(session, { state: 'queued', ref: undefined, endedAt: undefined })))!;
      const { history, unheard } = toldBefore(next, { ...sessionById(session)!, ...over });
      return { history: linesOf(history), unheard: linesOf(unheard) };
    },
  };
}

const linesOf = (told: string | undefined) =>
  told
  && [...told.matchAll(/^(?:User|Assistant):\n(\(A summary of what was said here\)\n)?(.+)$/gm)].map(([, summary, line]) =>
    summary ? `= ${line}` : line,
  );

it('is nothing where nothing was said', () => {
  const { one, told } = thread();
  expect(told(one)).toEqual({});
});

it('is all of it for a session that is new', () => {
  const { one, other, turn, told } = thread();
  turn(one, 'apples');
  turn(other, 'pears');
  expect(told(other, { ref: undefined })).toEqual({ history: ['apples', 'apples!', 'pears', 'pears!'] });
});

it('is what was said since it last spoke, and nothing where that is nothing', () => {
  const { one, other, turn, told } = thread();
  const all = ['apples', 'apples!', 'pears', 'pears!', 'plums', 'plums!'];
  turn(one, 'apples');
  turn(other, 'pears');
  turn(one, 'plums');
  expect(told(one)).toEqual({ history: all });
  expect(told(other)).toEqual({ history: all, unheard: ['plums', 'plums!'] });
});

it('is what the user said to it, where that never got to it', () => {
  const { one, turn, told } = thread();
  turn(one, 'apples');
  turn(one, 'pears', { state: 'failed', ref: undefined });
  expect(told(one).unheard).toEqual(['pears', 'pears!']);
});

it('leaves out what was not said to an agent, or by one', () => {
  const { one, other, say, turn, told } = thread();
  turn(other, 'apples');
  say('user', '/status', { isCommand: true, command: 'status' });
  say('assistant', 'Shall it?', { autoHide: true });
  say('system', 'Context window is 26% full');
  say('user', 'never mind', { status: 'cancelled' });
  say('user', 'look', { references: { files: [{ path: '/work/a.txt', name: 'a.txt' }] } });
  expect(told(one).unheard).toEqual(['apples', 'apples!', 'look']);
});

it('says how much of a long conversation is left out', () => {
  const { one, other, turn } = thread();
  for (let count = 0; count < 30; count++) turn(other, `apples ${count}`);
  const { thread: id } = sessionById(one)!;
  const next = turnById(transact(() => addTurn({ thread: id, session: one, state: 'queued', requests: [] })))!;
  expect(toldBefore(next, sessionById(one)!).unheard).toContain('[20 earlier messages omitted]');
});

describe('a summary', () => {
  it('takes the place of what its agent had heard, and of nothing else', () => {
    const { one, other, turn, summary, told } = thread();
    turn(one, 'apples');
    turn(other, 'pears');
    turn(one, 'plums');
    turn(other, 'cherries');
    summary(one, 'We spoke of apples, pears and plums');
    expect(told(one)).toEqual({
      history: ['cherries', 'cherries!', '= We spoke of apples, pears and plums'],
      unheard: ['cherries', 'cherries!'],
    });
    expect(told(other).unheard).toEqual(['= We spoke of apples, pears and plums']);
  });

  it('takes the place of an earlier one, and is told with what is said after it', () => {
    const { one, other, turn, summary, told } = thread();
    turn(one, 'apples');
    summary(one, 'We spoke of apples');
    turn(one, 'pears');
    summary(one, 'We spoke of apples and pears');
    turn(one, 'plums');
    expect(told(one).unheard).toBeUndefined();
    expect(told(other).unheard).toEqual(['= We spoke of apples and pears', 'plums', 'plums!']);
  });

  it('of what was said from a message on takes the place of that alone, and is told to every agent', () => {
    const { one, other, turn, summary, told } = thread();
    turn(one, 'apples');
    const from = turn(one, 'pears');
    turn(other, 'plums');
    summary(one, 'We spoke of pears and plums', from);
    expect(told(one).unheard).toEqual(['= We spoke of pears and plums']);
    expect(told(other).unheard).toEqual(['apples', 'apples!', '= We spoke of pears and plums']);
    turn(one, 'cherries');
    expect(told(one).unheard).toBeUndefined();
    expect(told(other).history).toEqual(['apples', 'apples!', '= We spoke of pears and plums', 'cherries', 'cherries!']);
  });
});

it('is told by the app to agents that take turns', async () => {
  const [one, other] = AGENTS.map(({ provider }) => provider);
  const { thread: id, say } = chatWith(work, one);
  for (const [agent, text] of [
    [one, 'say apples'],
    [other, 'say pears'],
    [one, 'say plums'],
    [other, 'say cherries'],
  ] as const) {
    say(text, { agent: agent.id });
    await quietIn(id);
  }
  /** What an agent was told as its user said something: the line with that, and the one before, for Claude Code has the rest there */
  const told = (said: string) => {
    const lines = work.agents.journal().flatMap(({ told: line }) => (line ? [JSON.stringify(line)] : []));
    const at = lines.findIndex((line) => line.includes(`${said}"`));
    return lines.slice(at - 1, at + 1).join('\n');
  };
  expect(told('say pears')).toMatch(/say apples.*Assistant:\\+n+apples/);
  expect(told('say plums')).toMatch(/say pears.*Assistant:\\+n+pears/);
  expect(told('say plums')).not.toContain('say apples');
  expect(told('say cherries')).toMatch(/say plums.*Assistant:\\+n+plums/);
  expect(told('say cherries')).not.toMatch(/say apples|say pears/);
  expect(shownIn(id)).toHaveLength(8);
});

it.each(AGENTS)(
  'has the signs of an editor taken out of a call that was typed, and out of nothing that nobody typed: $provider.name',
  async ({ provider }) => {
    const one = chatWith(work, provider);
    const text = '/nothing 1 \\* 2';
    one.say(text);
    await one.quiet();
    send({ threadId: one.thread, agent: provider.id, plan: false, text }, scope);
    await one.quiet();
    expect(one.shown().filter((line) => line.startsWith('assistant:'))).toEqual(
      ['/nothing 1 * 2', text].map((said) => `assistant: I heard: ${said}`),
    );
  },
);

it.each(['/clear', '/reset', '/new it'])('is all that it was told, also after Claude Code would forget that: %s', async (command) => {
  const one = chatWith(work, AGENTS[0].provider);
  for (const text of ['say apples', command, 'recall']) {
    one.say(text);
    await one.quiet();
  }
  expect(one.shown().slice(2)).toEqual([
    `user: ${command}`,
    'assistant: ⚠️ This would have it forget what was said here. `/new` starts another chat.',
    'user: recall',
    expect.stringMatching(/^assistant: I was told: say apples \| .*recall$/s),
  ]);
});

describe('a file that Claude Code is told of after an `@`', () => {
  const [{ provider, free }, { provider: other }] = AGENTS;

  it.each<[whose: string, seen: string, tell: (one: Chat) => IdOf | Promise<IdOf>]>([
    ['the user typed', 'secret.txt', (one) => one.say('look @secret.txt').threadId],
    [
      'another agent said',
      'nothing',
      async (one) => {
        one.say('say @secret.txt', { agent: other.id });
        await one.quiet();
        return one.say('look').threadId;
      },
    ],
    [
      'a flow said',
      'nothing',
      ({ thread: threadId }) => send({ threadId, agent: provider.id, plan: false, text: 'look @secret.txt' }, scope).threadId,
    ],
    [
      'stands in a plan, which is carried out in a thread of its own',
      'nothing',
      async (one) => {
        one.say('plan look @secret.txt', { plan: true });
        return reply(await one.asked(), { kind: 'plan', decision: 'approve-afresh' }).threadId!;
      },
    ],
  ])('is read for it where it is what %s: %s', async (_, seen, tell) => {
    await writeFile(join(work.folder, 'secret.txt'), 'hunter2');
    const told = await tell(chatWith(work, provider, free));
    await quietIn(told);
    expect(shownIn(told).at(-1)).toBe(`assistant: I was shown: ${seen}`);
  });
});
