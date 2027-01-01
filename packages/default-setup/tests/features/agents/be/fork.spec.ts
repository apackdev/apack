// A thread that goes on from a point of another: what it holds, what its agents remember, and that neither thread has
// anything to do with the other from there on.
import { describe, expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { fork } from '#features/agents/be/fork.ts';
import { changeSession, findSession, sessionsOf, turnsOf } from '#features/agents/be/repository.ts';
import { modeAfterPlanning, modeNow } from '#features/agents/be/session-settings.ts';
import { revert, summarize } from '#features/agents/be/turn-back.ts';
import { agentViews } from '#features/agents/be/views.ts';
import { transact, update } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { threadQueries } from '#features/threads/be/repository/index.ts';
import { agentsAtWork, toldTo } from './_support/agents-at-work.ts';
import { AGENTS, askedIn, chatWith, failing, inThread, permit, scope, slowly, toldToFlows } from './_support/chats.ts';

const work = agentsAtWork();

describe.each(AGENTS.map((agent) => ({ name: agent.provider.name, ...agent })))('$name', ({ provider, free, strict }) => {
  const chat = (settings: Record<string, unknown> = free) => {
    const one = chatWith(work, provider, settings);
    return {
      ...one,
      /** The thread that goes on from a line of it, or from its last */
      fork(line?: string) {
        const shown = one.shown();
        const at = line === undefined ? shown.length - 1 : shown.indexOf(line);
        const { id } = threadQueries.messages(one.thread)[at];
        return inThread(fork({ threadId: one.thread, messageId: id }, scope).threadId, provider);
      },
    };
  };
  const converse = async (one: Pick<ReturnType<typeof chat>, 'say' | 'quiet'>, ...texts: string[]) => {
    for (const text of texts) {
      one.say(text);
      await one.quiet();
    }
  };

  it('holds what was said up to a message, and its agent remembers as much', async () => {
    const one = chat();
    await converse(one, 'say one', 'say two');
    const other = one.fork('assistant: one');
    expect(other.shown()).toEqual(['user: say one', 'assistant: one']);
    await converse(other, 'recall');
    expect(other.shown().at(-1)).toBe('assistant: I was told: say one | recall');
    await converse(one, 'recall');
    expect(one.shown().at(-1)).toBe('assistant: I was told: say one | say two | recall');
  });

  it('works where the other does, and as it is set', async () => {
    const one = chat();
    transact(() => update(one.thread, { topic: 'Colours', instructions: 'Be brief' }));
    await converse(one, 'say one');
    const allowed = { allowedTools: ['WebFetch(domain:example.com)'], addDirs: ['/work/state'] };
    transact(() => changeSession(one.session().id, allowed));
    const threads = [one.fork(), one.fork()].map(({ thread }) => threadQueries.byId(thread));
    expect(threads).toMatchObject([
      { topic: 'Fork 1 - Colours', instructions: 'Be brief', agent: provider.id },
      { topic: 'Fork 2 - Colours' },
    ]);
    expect(sessionsOf(threads[0]!.id)).toMatchObject([{ cwd: work.folder, settings: free, ...allowed }]);
  });

  it('has an agent that was in on nothing of it begin where the one works that was', async () => {
    const one = chat();
    await converse(one, 'say one');
    const another = AGENTS.find((agent) => agent.provider !== provider)!.provider.id;
    one.say('say two', { agent: another });
    await one.quiet();
    const elsewhere = { cwd: '/work/its-own', worktreeOf: '/work' };
    const said = { allowedTools: ['Bash(make)'], distrusts: work.folder };
    transact(() => changeSession(findSession(one.thread, another)!.id, { ...elsewhere, ...said }));
    const [early, whole] = [one.fork('assistant: one'), one.fork()];
    await Promise.all([early.quiet(), whole.quiet()]);
    const its = () => findSession(early.thread, another)!;
    for (const name of ['cwd', 'worktreeOf']) expect(its()).not.toHaveProperty(name);
    expect(agentViews.chosen({ threadId: early.thread, agent: another }).folder).toBe(work.folder);
    early.say('say here', { agent: another });
    await early.quiet();
    // What its user said of it goes for it here too
    expect(its()).toMatchObject({ cwd: work.folder, ...said });
    // One that was goes on where it was
    expect(findSession(whole.thread, another)).toMatchObject(elsewhere);
  });

  it('plans as the other does, and carries its plan out as that was set before', async () => {
    const one = chat(strict);
    await converse(one, 'say one');
    one.work('plan');
    const copy = one.fork().session();
    expect([modeNow(copy)?.id, modeAfterPlanning(copy)?.id]).toEqual(['plan', 'ask']);
  });

  it('has turns of its own, that say what those they are copies of do', async () => {
    const one = chat();
    await converse(one, 'say one', 'say two');
    const [first] = one.turns();
    const other = one.fork('assistant: one');
    const [copy, ...others] = other.turns();
    expect(others).toEqual([]);
    const [asked, answered] = threadQueries.messages(other.thread);
    const { ref, usage, startedAt, endedAt } = first;
    expect(copy).toMatchObject({ state: 'done', ref, usage, startedAt, endedAt, message: asked.id, reply: answered.id });
    expect([asked.turn, answered.turn]).toEqual([copy.id, copy.id]);
    expect(copy.id).not.toBe(first.id);
  });

  it('keeps what is said in it until its agent has its copy, and then answers it', async () => {
    const one = chat();
    await converse(one, 'say one');
    const goOn = slowly(provider, 'fork');
    const other = one.fork();
    other.say('recall');
    expect(other.shown()).toEqual(['user: say one', 'assistant: one', 'user: (queued) recall']);
    goOn();
    await other.quiet();
    expect(other.shown().at(-1)).toBe('assistant: I was told: say one | recall');
  });

  it.each([
    ['can not copy its session', 'It lost its notes', ' It lost its notes'],
    ['has no session to copy any more', undefined, ''],
  ])('is told what was said where the agent %s', async (_, why, said) => {
    const one = chat();
    await converse(one, 'say one');
    failing(provider, why);
    const other = one.fork();
    await other.quiet();
    await converse(other, 'say two');
    expect(other.shown().slice(2)).toEqual([
      `system: ⚠️ Couldn't copy ${provider.name}'s session, so it starts a new one here and is given the conversation so far.${said}`,
      'user: say two',
      'assistant: two',
    ]);
    expect(toldTo(work.agents)).toMatch(/You go on with a conversation the user had before.*say one/);
  });

  it('from a turn under way holds what was said by then, which its agent is told, and the turn goes on', async () => {
    const one = chat();
    await converse(one, 'say one');
    one.say('say two then read notes.txt then wait go then say three');
    await settles(() => expect(one.shown()).toContain('assistant: [ok] two'));
    const other = one.fork();
    expect(other.shown().slice(2)).toEqual(['user: say two then read notes.txt then wait go then say three', 'assistant: [ok] two']);
    const [, , , { blocks }] = threadQueries.messages(other.thread);
    expect(blocks).toMatchObject([{ type: 'tool-activity', props: { state: 'done' } }]);
    expect(other.turns()).toHaveLength(1);
    await other.quiet();
    await converse(other, 'say here');
    expect(toldTo(work.agents)).toMatch(/Since you last answered, this was said here without you:.*say two/);

    work.agents.release('go');
    await one.quiet();
    expect(one.shown().at(-1)).toBe('assistant: [ok] two\n\nthree');
  });

  it('asks nothing of what the other still asks', async () => {
    const one = chat(strict);
    one.say('run make it then say done');
    await one.asked();
    const other = one.fork();
    expect(other.shown().at(-1)).toBe('asked: Canceled — make it');
    expect(other.turns()).toEqual([]);
    expect(other.session()).toMatchObject({ cwd: work.folder });
    permit(await askedIn(one.thread));
    await one.quiet();
    expect(one.shown().at(-1)).toBe('assistant: done');
  });

  it('forgets as well what the other was still to forget', async () => {
    const one = chat();
    await converse(one, 'say one');
    const { messageId } = one.say('say two');
    await one.quiet();
    revert({ threadId: one.thread, messageId }, scope);
    const other = one.fork();
    await other.quiet();
    await converse(other, 'recall');
    expect(other.shown().at(-1)).toBe('assistant: I was told: say one | recall');
  });

  it('can be taken back before its agent has its copy, and then knows no more than it holds', async () => {
    const one = chat();
    await converse(one, 'say one', 'say two');
    const goOn = slowly(provider, 'fork');
    const other = one.fork();
    const [, , { id }] = threadQueries.messages(other.thread);
    revert({ threadId: other.thread, messageId: id }, scope);
    other.say('say three');
    goOn();
    await other.quiet();
    expect(other.shown()).toEqual(['user: say one', 'assistant: one', 'user: say three', 'assistant: three']);
    const [, history] = /You go on with a conversation the user had before(.*)/.exec(toldTo(work.agents))!;
    expect(history).toContain('say one');
    expect(history).not.toContain('say two');
  });

  it('goes on from a summary, and hides what that takes the place of', async () => {
    const one = chat();
    await converse(one, 'say one', 'say two');
    const { messageId } = one.say('say three');
    await one.quiet();
    summarize({ threadId: one.thread, messageId }, scope);
    await one.quiet();
    const other = one.fork();
    const messages = (thread: IdOf) => threadQueries.messages(thread);
    const hidden = (thread: IdOf) => messages(thread).flatMap(({ compacted, text }) => (compacted ? [text] : []));
    expect(hidden(other.thread)).toEqual(['say three', 'three']);
    const summary = turnsOf(other.thread).at(-1)!;
    expect(summary).toMatchObject({ compacts: true, state: 'done' });
    expect(messages(other.thread).find(({ id }) => id === summary.compactsFrom)).toMatchObject({ text: 'say three' });
    await converse(other, 'recall');
    expect(other.shown().at(-1)).toBe('assistant: I was told: say one | say two | recall');
  });

  it('is refused from a message the thread has no more', async () => {
    const one = chat();
    const { messageId } = one.say('say one');
    await one.quiet();
    revert({ threadId: one.thread, messageId }, scope);
    expect(() => fork({ threadId: one.thread, messageId }, scope)).toThrow('This message is no longer in the thread');
  });

  it('is told to the flows', async () => {
    const one = chat();
    const { messageId } = one.say('say one');
    await one.quiet();
    let newThreadId: IdOf | undefined;
    const told = await toldToFlows(async () => {
      newThreadId = fork({ threadId: one.thread, messageId }, scope).threadId;
    });
    expect(told).toEqual([
      expect.objectContaining({
        name: 'thread.fork',
        payload: { sourceThreadId: one.thread, sourceMessageId: messageId, newThreadId },
      }),
    ]);
  });
});

it('holds a session for each agent that was in on what was said', async () => {
  const [{ provider: claude }, { provider: codex }] = AGENTS;
  const one = chatWith(work, claude);
  one.say('say one');
  await one.quiet();
  one.say('say two', { agent: codex.id });
  await one.quiet();
  const [, , , { id }] = threadQueries.messages(one.thread);
  const { threadId } = fork({ threadId: one.thread, messageId: id }, scope);
  const other = inThread(threadId, claude);
  await other.quiet();
  other.say('recall');
  await other.quiet();
  expect(other.shown().at(-1)).toBe('assistant: I was told: say one | recall');
  other.say('recall', { agent: codex.id });
  await other.quiet();
  expect(other.shown().at(-1)).toBe('assistant: I was told: say two | recall');
});
