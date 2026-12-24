// What a window has done to threads, by the way it asks: the app's asks.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { startApp, takeSystemErrors } from '@apackdev/testing/harness';
import { testRootEvents } from '@apackdev/sdk/testing';
import { sessionsOf, turnsOf } from '#features/agents/be/repository.ts';
import { isHeld } from '#features/agents/be/turn.ts';
import * as claudeTurns from '#features/code/be/services/claude-code/handle-store.ts';
import * as codexTurns from '#features/code/be/services/codex/handle-store.ts';
import { listThreads } from '#features/threads/be/thread-list.ts';
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { threadCommands, threadQueries, chatCommands } from '#features/threads/be/repository/index.ts';
import { agentsAtWork } from '../../agents/be/_support/agents-at-work.ts';
import { AGENTS, chatWith } from '../../agents/be/_support/chats.ts';

/** The connection of the window that asks */
const window = { client: 'c-main' };

async function openApp() {
  const app = await startApp({ systems: ['threads'] });
  await app.connect();
  return { ...app, asked: (type: string, args: object) => app.ask('threads', { type, ...args }, window) };
}

const thread = (topic: string) => threadCommands.create({ topic, instructions: '' }).id as IdOf;
const byId = (id: unknown) => threadQueries.byId(id as IdOf);
const linksOf = (id: IdOf) => threadQueries.linkedThreads(id).map(({ relation, topic }) => `${relation} ${topic}`);
const refused = (kind: string, message = '') => ({ ok: false, failure: { kind, message: expect.stringContaining(message) } });
const done = { ok: true, value: undefined };

describe('a new thread', () => {
  it('says what was given, stands under its parent, and is told by its id', async () => {
    const app = await openApp();
    const [parent, other] = [thread('Parent'), thread('Other')];
    const made = await app.asked('create', {
      topic: 'Made',
      instructions: 'At length',
      tags: ['work'],
      linkedThreads: [{ relation: 'blocked by', id: other }],
      parent,
    });
    if (!made.ok) throw new Error(made.failure.message);
    expect(byId(made.value)).toMatchObject({ topic: 'Made', instructions: 'At length', tags: ['work'], status: 'Backlog' });
    expect(linksOf(made.value as IdOf)).toEqual(['blocked by Other']);
    expect(linksOf(parent)).toEqual(['parent_of Made']);
  });

  it('is not made without a name, under a thread that was deleted, or with links that close a loop', async () => {
    const app = await openApp();
    const parent = thread('Parent');
    const before = listThreads({}).total;
    expect(await app.asked('create', { topic: ' ' })).toMatchObject(refused('invalid', 'name'));
    expect(await app.asked('create', { topic: 'Child', parent: 'Thread-gone' })).toMatchObject(refused('gone'));
    expect(await app.asked('create', { topic: 'Child', parent, linkedThreads: [{ relation: 'parent_of', id: parent }] })).toMatchObject(
      refused('invalid', 'already the parent'),
    );
    expect(listThreads({}).total).toBe(before);
    expect(takeSystemErrors(), 'a refusal is for whoever asked, and no fault to report').toEqual([]);
  });
});

describe('what a thread says of itself', () => {
  it('changes as it is given, the rest staying as it is', async () => {
    const app = await openApp();
    const [id, other] = [thread('One'), thread('Other')];
    threadCommands.update(id, { tags: ['work'], linkedThreads: [{ relation: 'blocks', id: other }] });

    expect(await app.asked('update', { id, topic: 'Renamed' })).toEqual(done);
    expect(byId(id)).toMatchObject({ topic: 'Renamed', tags: ['work'] });
    expect(await app.asked('update', { id, instructions: 'At length', tags: [], linkedThreads: [] })).toEqual(done);
    expect(byId(id)).toMatchObject({ topic: 'Renamed', instructions: 'At length', tags: [] });
    expect(linksOf(id)).toEqual([]);
  });

  it('stays as it was where a link would close a loop, no name is left, or the thread is gone', async () => {
    const app = await openApp();
    const [one, two] = [thread('One'), thread('Two')];
    threadCommands.update(one, { linkedThreads: [{ relation: 'blocks', id: two }] });
    const loop = [
      { relation: 'blocked by', id: one },
      { relation: 'blocks', id: one },
    ];
    expect(await app.asked('update', { id: two, topic: 'Renamed', linkedThreads: loop })).toMatchObject(
      refused('invalid', 'already blocks'),
    );
    expect(await app.asked('update', { id: two, topic: '' })).toMatchObject(refused('invalid', 'name'));
    expect(byId(two)).toMatchObject({ topic: 'Two' });
    expect(linksOf(two)).toEqual(['blocked by One']);
    expect(await app.asked('update', { id: 'Thread-gone', topic: 'Nothing' })).toMatchObject(refused('gone'));
    expect(takeSystemErrors()).toEqual([]);
  });

  it('is told to the flows where it is the status', async () => {
    const app = await openApp();
    const id = thread('One');
    const told: unknown[] = [];
    onTestFinished(testRootEvents.onIncoming(({ event }) => event.type === 'FLOW_EVENT' && told.push(event)));
    await app.asked('update', { id, topic: 'Renamed' });
    await app.asked('update', { id, status: 'Done' });
    await app.settle();
    expect(told).toMatchObject([{ name: 'thread.status.changed', payload: { threadId: id, status: 'Done' } }]);
  });
});

it('pins and archives several at once, and brings them back', async () => {
  const app = await openApp();
  const ids = [thread('One'), thread('Two')];
  const holding = (filter: object) => listThreads({ filter, order: 'created' }).threads.filter(({ pinned }) => pinned).length;
  expect(await app.asked('pin', { ids: [...ids, 'Thread-gone'], pinned: true })).toEqual(done);
  expect(holding({ archived: false })).toBe(2);
  await app.asked('pin', { ids, pinned: false });
  expect(holding({ archived: false })).toBe(0);

  expect(await app.asked('archive', { ids: [...ids, 'Thread-gone'], archived: true })).toEqual(done);
  expect(listThreads({ filter: { archived: true } }).total).toBe(2);
  await app.asked('archive', { ids, archived: false });
  expect(listThreads({ filter: { archived: true } }).total).toBe(0);
});

it('puts threads under another, from under the one they stood under, and never above the one they are under', async () => {
  const app = await openApp();
  const [top, before, one, two] = ['Top', 'Before', 'One', 'Two'].map(thread);
  threadCommands.setParent(before, [one]);
  expect(await app.asked('setParent', { ids: [one, two, top, 'Thread-gone'], parent: top })).toEqual(done);
  expect(linksOf(top).toSorted()).toEqual(['parent_of One', 'parent_of Two']);
  expect(linksOf(before)).toEqual([]);

  expect(await app.asked('setParent', { ids: [before, top], parent: one })).toMatchObject(refused('invalid', '"One" stands under "Top"'));
  expect(linksOf(one), 'the one that could go stays where it was too').toEqual([]);
  expect(await app.asked('setParent', { ids: [one], parent: 'Thread-gone' })).toMatchObject(refused('gone'));
});

describe('deleting a thread', () => {
  const work = agentsAtWork();

  it.each(AGENTS)('takes all of it, and ends what $provider.name does in it', async ({ provider, strict }) => {
    const app = await openApp();
    const one = chatWith(work, provider, strict);
    one.say('run make it then say done');
    await one.asked();
    expect(await app.asked('delete', { ids: [one.thread] })).toEqual(done);

    expect(byId(one.thread)).toBeUndefined();
    expect(query('Message').ids()).toEqual([]);
    expect([turnsOf(one.thread), sessionsOf(one.thread)]).toEqual([[], []]);
    expect(isHeld(one.thread)).toBe(false);
    expect(await app.asked('delete', { ids: [one.thread] }), 'one another window deleted is as it should be').toEqual(done);
  });

  it('ends what the flows run of an agent in it', async () => {
    const app = await openApp();
    const id = thread('One');
    const [kill, abort] = [vi.fn(), vi.fn(async () => {})];
    claudeTurns.storeHandle(claudeTurns.claimTurn(id)!, { kill } as never);
    codexTurns.storeHandle(codexTurns.claimTurn(id)!, { codexThreadId: 'c', turnId: 't', abort } as never);
    expect(await app.asked('delete', { ids: [id] })).toEqual(done);
    expect(kill).toHaveBeenCalledOnce();
    expect(abort).toHaveBeenCalledOnce();
  });

  it('leaves all of them where one is pinned, and says which', async () => {
    const app = await openApp();
    const [one, two] = [thread('One'), thread('Two')];
    threadCommands.update(two, { pinned: true });
    expect(await app.asked('delete', { ids: [one, two] })).toMatchObject(refused('pinned', '"Two" is pinned'));
    expect([byId(one), byId(two)]).toMatchObject([{ topic: 'One' }, { topic: 'Two' }]);
  });
});

it('writes the threads to a folder, and takes them in from it again', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'threads-'));
  onTestFinished(() => fs.rmSync(folder, { recursive: true, force: true }));
  const app = await openApp();
  const [one, two] = [thread('One'), thread('Two')];
  chatCommands.addMessage({ threadId: one, text: 'Hello', sender: 'user' });

  const exported = await app.asked('export', { directory: folder });
  expect(exported).toMatchObject({ ok: true, value: { threadCount: 2, filePath: expect.stringContaining(folder) } });
  const directory = path.dirname((exported as { value: { filePath: string } }).value.filePath);

  await app.asked('delete', { ids: [one] });
  const imported = { count: 1, errors: [expect.stringContaining('"Two"')] };
  expect(await app.asked('import', { directory }), 'the one that is still there is said to be left').toEqual({ ok: true, value: imported });
  expect(byId(one)).toMatchObject({ topic: 'One' });
  expect(threadQueries.messages(one)).toMatchObject([{ text: 'Hello', sender: 'user' }]);
  expect(byId(two)).toMatchObject({ topic: 'Two' });

  expect(await app.asked('import', { directory: folder })).toMatchObject(refused('invalid', 'exported-threads.json'));
});
