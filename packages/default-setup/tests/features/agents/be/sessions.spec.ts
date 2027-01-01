// Sessions an agent has of its own, from a terminal or another app: a thread goes on with one, or one is made of each.
import * as fs from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { agentCommands } from '#features/agents/be/commands.ts';
import { importSessions, type ImportOptions } from '#features/agents/be/import.ts';
import type { AgentModel } from '#features/agents/be/provider.ts';
import { findSession } from '#features/agents/be/repository.ts';
import { modeNow } from '#features/agents/be/session-settings.ts';
import { findNamed, startThreadWith, takeOver } from '#features/agents/be/sessions.ts';
import { revert } from '#features/agents/be/turn-back.ts';
import { agentViews } from '#features/agents/be/views.ts';
import { shownMessage } from '#features/threads/be/chat-page.ts';
import type { Message } from '#features/threads/entities.ts';
import { transact } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { threadQueries } from '#features/threads/be/repository/index.ts';
import { askedOn } from '../../../_support/agent-programs.ts';
import { agentsAtWork, takeTurn, toldTo } from './_support/agents-at-work.ts';
import { AGENTS, chatWith, inThread, scope } from './_support/chats.ts';

const work = agentsAtWork();

const threadOf = (id: IdOf) => threadQueries.byId(id)!;
const messagesIn = (thread: IdOf) => threadQueries.messages(thread) as Message[];

describe.each(AGENTS.map((agent) => ({ name: agent.provider.name, ...agent })))('$name', ({ provider }) => {
  /** Has a session made in a terminal, and answers what the agent calls it */
  const elsewhere = async (texts: string[], cwd = work.folder, settings?: Record<string, unknown>) => {
    let ref: string | undefined;
    for (const text of texts) {
      const heard = await takeTurn(provider, cwd, text, { ref, settings });
      await heard.ended;
      ref = heard.ref;
    }
    return provider.sessions.nameOf(ref!);
  };
  const read = async (ref: string) => (await provider.sessions.read(ref))!;

  describe('a thread that goes on with one', () => {
    it('holds what was said in it, and can be taken back into it', async () => {
      const session = await read(await elsewhere(['say one', 'say two', 'say three']));
      const thread = transact(() => startThreadWith(provider, session, 'From a terminal', ['kept']));
      expect(threadOf(thread)).toMatchObject({ topic: 'From a terminal', agent: provider.id, tags: ['kept', provider.id] });
      const one = inThread(thread, provider);
      expect(one.shown()).toEqual([
        'user: say one',
        'assistant: one',
        'user: say two',
        'assistant: two',
        'user: say three',
        'assistant: three',
      ]);
      expect(one.turns()).toHaveLength(3);

      one.say('recall');
      await one.quiet();
      expect(one.shown().at(-1)).toBe('assistant: I was told: say one | say two | say three | recall');
      revert({ threadId: thread, messageId: messagesIn(thread)[2].id }, scope);
      one.say('recall');
      await one.quiet();
      expect(one.shown()).toEqual(['user: say one', 'assistant: one', 'user: recall', 'assistant: I was told: say one | recall']);
    });

    it('has each message at the time it was said, and one without a word is no message', () => {
      const [then, later] = [Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 2)];
      const turns = [
        { ref: 'one', user: 'say one', reply: '', at: then },
        { ref: 'two', user: 'say two', reply: 'two', at: later },
      ];
      const thread = transact(() => startThreadWith(provider, { ref: 'a session', title: 'Old', turns }, 'Old'));
      expect(messagesIn(thread).map(({ text, timestamp }) => [text, timestamp])).toEqual([
        ['say one', then],
        ['say two', later],
        ['two', later],
      ]);
      expect(threadOf(thread).lastMessageTimestamp).toBe(later);
      // Nobody knows how long the agent took, so nothing is said of that under its reply
      expect(shownMessage(messagesIn(thread)[2].id)?.took).toMatchObject({ startedAt: undefined, endedAt: later });
    });

    it('is shown on the model that it has before its first turn in the thread, which goes on with that', async () => {
      const inFolder = { agent: provider.id, folder: work.folder };
      await agentCommands.findModels(inFolder, scope);
      const { models, own } = agentViews.models(inFolder);
      const nameOf = ({ id, runs = id }: AgentModel) => runs;
      const its = models.find(({ id }) => id === own)!;
      const another = models.find((model) => nameOf(model) !== nameOf(its))!;
      const session = await read(await elsewhere(['say one'], work.folder, { model: another.id }));
      const thread = transact(() => startThreadWith(provider, session, 'Old'));
      const shown = () => agentViews.chosen({ threadId: thread });
      expect(shown()).toMatchObject({ model: another.id, isEffortChosen: false });
      expect(shown()).not.toHaveProperty('isByItself');

      const one = inThread(thread, provider);
      one.say('say two');
      await one.quiet();
      expect(shown()).toMatchObject({ model: another.id });
      expect(askedOn(work.agents).at(-1)).toMatchObject({ model: nameOf(another) });
    });

    it('is in the mode that new threads start in, and on the model that it has unless another was chosen for the thread', () => {
      const session = { ref: 'a session', title: 'Old', turns: [{ ref: 'one', user: 'say one', reply: 'one' }] };
      const ofNewThreads = { mode: 'ask', model: 'for-new-threads', effort: 'low' };
      const settings = settingsOf('agents');
      settings.set({ path: ['agents', provider.id], value: { ...settings.get().agents[provider.id], ...ofNewThreads } });
      const thread = transact(() => startThreadWith(provider, session, 'Old'));
      const its = findSession(thread, provider.id)!;
      expect(modeNow(its)?.id).toBe('ask');
      expect(its.settings).not.toHaveProperty('model');

      const { mode: _, ...speed } = ofNewThreads;
      const one = chatWith(work, provider, { ...its.settings, ...speed, model: 'chosen' });
      transact(() => takeOver(one.session().id, one.thread, session));
      expect(one.session().settings).toEqual({ ...its.settings, model: 'chosen' });
    });
  });

  it('is called after what the user said first in it, in one line, also where its agent was told above that what was said', async () => {
    const { provider: other } = AGENTS.find((agent) => agent.provider !== provider)!;
    const chat = chatWith(work, other);
    chat.say('say one');
    await chat.quiet();
    chat.say('say \\*\\*two\\*\\*\n\nand three', { agent: provider.id });
    await chat.quiet();
    expect(toldTo(work.agents)).toContain('You go on with a conversation');

    const ref = provider.sessions.nameOf(findSession(chat.thread, provider.id)!.ref!);
    const listed = await provider.sessions.list({ cwd: work.folder, limit: 10 });
    expect(listed.find((session) => session.ref === ref)?.title).toBe('say **two** and three');
  });

  it('is found by what the agent calls it, or by the start of its title in the folder', async () => {
    const other = fs.realpathSync(await mkdtemp(path.join(tmpdir(), 'other-')));
    onTestFinished(() => rm(other, { recursive: true, force: true }));
    const [here, there] = [await elsewhere(['say one']), await elsewhere(['say one more'], other)];
    await provider.sessions.rename(here, 'A House of Bricks');
    const found = async (named: string) => (await findNamed(provider, named, work.folder))?.ref;
    expect(await found(here)).toBe(here);
    expect(await found('a house')).toBe(here);
    expect(await found(there)).toBe(there);
    expect(await found('say one')).toBeUndefined();
  });

  describe('importing them', () => {
    const importing = async (which: { cwd?: string; limit?: number } = {}, options: Partial<ImportOptions> = {}) =>
      importSessions(provider, await provider.sessions.list({ cwd: work.folder, limit: Infinity, ...which }), {
        signal: scope.signal,
        ...options,
      });

    it('makes a thread of each that has none', async () => {
      const other = fs.realpathSync(await mkdtemp(path.join(tmpdir(), 'other-')));
      onTestFinished(() => rm(other, { recursive: true, force: true }));
      const here = [await elsewhere(['say one']), await elsewhere(['say two'])];
      const there = await elsewhere(['say three'], other);
      const known = chatWith(work, provider);
      known.say('say four');
      await known.quiet();

      const found: number[] = [];
      const first = await importing({}, { onFound: (count) => found.push(count) });
      expect(first).toMatchObject({ known: 1, failed: 0 });
      expect(first.threads.map((thread) => findSession(thread, provider.id)!.ref).sort()).toEqual([...here].sort());
      expect(first.threads.map((thread) => threadOf(thread).topic).sort()).toEqual(
        ['say one', 'say two'].map((title) => `[${path.basename(work.folder)}] ${title}`),
      );
      const { timestamp, lastMessageTimestamp, lastVisitedTimestamp, ...thread } = threadOf(first.threads[0]);
      expect(thread).toMatchObject({ tags: ['imported', provider.id], agent: provider.id });
      // Among the threads that were last used it stands where the session was
      expect(lastVisitedTimestamp).toBe(lastMessageTimestamp);
      expect(lastVisitedTimestamp).toBeLessThan(timestamp);
      expect(findSession(first.threads[0], provider.id)).toMatchObject({ cwd: work.folder });

      const all = await importing({ cwd: undefined }, { onFound: (count) => found.push(count) });
      expect(all).toMatchObject({ known: 3, failed: 0 });
      expect(all.threads.map((thread) => findSession(thread, provider.id)!.ref)).toEqual([there]);
      expect(found).toEqual([2, 1]);
    });

    it('leaves out what a thread went on from in a copy, which has in it what was taken back', async () => {
      const one = chatWith(work, provider);
      one.say('say one');
      await one.quiet();
      const { messageId } = one.say('say two');
      await one.quiet();
      const { ref } = one.session();
      revert({ threadId: one.thread, messageId }, scope);
      one.say('say three');
      await one.quiet();
      expect(one.session().ref).not.toBe(ref);
      const there = await provider.sessions.list({ cwd: work.folder, limit: Infinity });
      expect(there.map((session) => session.ref).sort()).toEqual([ref, one.session().ref].sort());
      expect(await importing()).toEqual({ threads: [], known: 2, failed: 0 });
    });

    it('goes on past one that can not be read, and stops where nobody waits', async () => {
      for (const text of ['say one', 'say two', 'say three']) await elsewhere([text]);
      const reading = vi.spyOn(provider.sessions, 'read').mockRejectedValueOnce(new Error('out of order'));
      onTestFinished(() => void reading.mockRestore());
      const some = await importing({ limit: 2 });
      expect(some).toMatchObject({ known: 0, failed: 1 });
      expect(some.threads).toHaveLength(1);
      expect(await importing({}, { signal: AbortSignal.abort() })).toMatchObject({ threads: [], failed: 0 });
      expect((await importing()).threads).toHaveLength(2);
    });
  });
});
