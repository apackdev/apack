// What every list of threads is an answer to: which threads, in what order, and how many.
import { describe, expect, it } from 'vitest';
import { startApp } from '@apackdev/tools/testing/harness';
import { listThreads, tagsInUse, type ThreadList, type ThreadListArgs } from '#features/threads/be/thread-list.ts';
import { addSession, addTurn } from '#features/agents/be/repository.ts';
import type { Turn } from '#features/agents/entities.ts';
import { transact, write } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { threadCommands, threadQueries } from '#features/threads/be/repository/index.ts';
import type { ThreadEntity } from '#features/threads/be/types.ts';

/** The thread as it is stored, its times in days, and how far the last turn of its agent is */
type Given = Partial<Pick<ThreadEntity, 'status' | 'tags' | 'pinned' | 'archived'>> & {
  turn?: Turn['state'];
  made?: number;
  visited?: number;
  said?: number;
  under?: IdOf;
};

function thread(topic: string, { made = 1, visited, said, under, turn, ...fields }: Given = {}): IdOf {
  return transact(() => {
    const { id } = threadCommands.create({ topic, instructions: 'What it is about' });
    if (turn) {
      const session = addSession({ thread: id, provider: 'codex' });
      write(id).set('turn', addTurn({ thread: id, session, state: turn, requests: [], endedAt: made }));
    }
    write(id).setMany({
      ...fields,
      timestamp: made,
      ...(visited && { lastVisitedTimestamp: visited }),
      ...(said && { lastMessageTimestamp: said }),
    });
    if (!said) write(id).delete('lastMessageTimestamp');
    if (under) threadCommands.addLinks(under, [{ relation: 'parent_of', id }]);
    return id;
  });
}

const names = (args: ThreadListArgs) => listThreads(args).threads.map(({ topic }) => topic);

describe('a list of threads', () => {
  it('holds the threads all of what is asked for holds for', () => {
    const release = thread('Release', { made: 6, status: 'Open', tags: ['work', 'soon'], turn: 'running' });
    thread('Sign-in', { made: 5, status: 'Open', tags: ['work'], under: release });
    thread('Holiday', { made: 4, status: 'Done', tags: ['home'], pinned: true });
    thread('Old plan', { made: 3, status: 'Gone', archived: true, tags: ['work'] });
    const last = thread('Signs', { made: 2, status: 'Gone' });

    const holds: Array<[ThreadListArgs['filter'], string[]]> = [
      [undefined, ['Release', 'Sign-in', 'Holiday', 'Old plan', 'Signs']],
      [{ archived: false }, ['Release', 'Sign-in', 'Holiday', 'Signs']],
      [{ archived: true }, ['Old plan']],
      [{ pinned: true }, ['Holiday']],
      [{ pinned: false, archived: false }, ['Release', 'Sign-in', 'Signs']],
      [{ statuses: ['Open', 'Done'] }, ['Release', 'Sign-in', 'Holiday']],
      [{ exceptStatuses: ['Open', 'Done'] }, ['Old plan', 'Signs']],
      [{ tags: ['soon', 'home'] }, ['Release', 'Holiday']],
      [{ states: ['working'] }, ['Release']],
      [{ states: ['idle'], archived: false }, ['Sign-in', 'Holiday', 'Signs']],
      [{ isRoot: true, archived: false }, ['Release', 'Holiday', 'Signs']],
      [{ text: ' SIGN' }, ['Sign-in', 'Signs']],
      [{ text: 'plan old' }, ['Old plan']],
      [{ text: 'in thr-' }, ['Sign-in']],
      [{ text: 'sign plan' }, []],
      [{ text: threadQueries.byId(last)!.shortCode.toLowerCase() }, ['Signs']],
      [{ ids: [last, release] }, ['Release', 'Signs']],
      [{ ids: [] }, []],
      [{ tags: ['work'], statuses: ['Open'], isRoot: true }, ['Release']],
    ];
    for (const [filter, expected] of holds) expect(names({ filter, order: 'created' }), JSON.stringify(filter)).toEqual(expected);
  });

  it('has no news of a thread that was left for another, and lists it after that one', async () => {
    const app = await startApp({ systems: ['threads'] });
    const left = thread('Left', { turn: 'done', made: Date.now() - 1000, visited: Date.now() - 2000 });
    const shown = thread('Shown');
    const seen = () => listThreads({ order: 'visited' }).threads.map(({ topic, state }) => [topic, state]);
    expect(seen()).toEqual([
      ['Left', 'success'],
      ['Shown', 'idle'],
    ]);
    await app.send('threads', { type: 'VIEW_THREAD', threadId: shown, left });
    expect(seen()).toEqual([
      ['Shown', 'idle'],
      ['Left', 'idle'],
    ]);
  });

  it('puts the latest first, by when each was made, visited, written to, or used either way', () => {
    thread('Made last', { made: 9 });
    thread('Visited last', { made: 1, visited: 30, said: 2 });
    thread('Written to last', { made: 2, visited: 3, said: 20 });
    // It came in today, with a conversation of long ago
    thread('Imported', { made: 40, said: 5 });

    expect(names({ order: 'created' })).toEqual(['Imported', 'Made last', 'Written to last', 'Visited last']);
    expect(names({ order: 'visited' })).toEqual(['Imported', 'Visited last', 'Made last', 'Written to last']);
    expect(names({ order: 'message' })).toEqual(['Written to last', 'Made last', 'Imported', 'Visited last']);
    expect(names({ order: 'used' })).toEqual(['Visited last', 'Written to last', 'Made last', 'Imported']);
    expect(names({}), 'what was used last, where no order is asked for').toEqual(names({ order: 'used' }));
  });

  it('puts the pinned ones before the others where that is asked, in the same order among themselves', () => {
    for (const [at, topic] of ['a', 'b', 'c', 'd'].entries()) thread(topic, { made: at + 1, pinned: topic < 'c' });
    expect(names({ order: 'created', pinnedFirst: true })).toEqual(['b', 'a', 'd', 'c']);
    expect(names({ order: 'created' })).toEqual(['d', 'c', 'b', 'a']);
  });

  it('says how many there are where it holds fewer', () => {
    for (let at = 1; at <= 5; at++) thread(`${at}`, { made: at, status: at === 1 ? 'Done' : 'Open' });
    const { threads, total } = listThreads({ filter: { statuses: ['Open'] }, order: 'created', limit: 2 });
    expect(threads.map(({ topic }) => topic)).toEqual(['5', '4']);
    expect(total).toBe(4);
  });

  it('holds what a row shows, and nothing of what is said in the thread or done in it', () => {
    const plain = thread('Plain', { made: 1 });
    const full = thread('Full', {
      made: 2,
      visited: 7,
      said: 8,
      status: 'Done',
      tags: ['work'],
      pinned: true,
      archived: true,
      turn: 'failed',
    });
    const shortCode = expect.stringMatching(/^THR-\d+$/);

    expect(listThreads({}).threads).toEqual([
      { id: full, shortCode, topic: 'Full', status: 'Done', tags: ['work'], state: 'error', usedAt: 8, pinned: true, archived: true },
      { id: plain, shortCode, topic: 'Plain', status: 'Backlog', tags: [], state: 'idle', usedAt: 1 },
    ]);
  });
});

it('answers every tag there is on a thread once, by name', () => {
  for (const tags of [['work', 'soon'], ['home', 'work'], []]) thread('One', { tags });
  expect(tagsInUse()).toEqual(['home', 'soon', 'work']);
});

it('shows a window what anyone changes, and not what its list does not hold', async () => {
  const [first, second] = [thread('First', { made: 2 }), thread('Second', { made: 1 })];
  const app = await startApp({ systems: ['threads'] });
  const list = app.watchView<ThreadList>('threads', 'threads', { filter: { archived: false }, order: 'created' });
  const next = async () => {
    const update = await list.next();
    if (!update.ok) throw new Error(update.error);
    return update.value.threads.map(({ topic }) => topic);
  };
  expect(await next()).toEqual(['First', 'Second']);

  transact(() => threadCommands.update(second, { topic: 'Renamed by a flow' }));
  expect(await next()).toEqual(['First', 'Renamed by a flow']);

  transact(() => threadCommands.update(first, { instructions: 'Something else' }));
  transact(() => threadCommands.update(first, { archived: true }));
  expect(await next(), 'nothing came for what the list does not show').toEqual(['Renamed by a flow']);

  transact(() => threadCommands.delete(second));
  expect(await next()).toEqual([]);
});
