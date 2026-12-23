// The one list of what needs the person: its order, who they are told of once, and what the key goes to next.
import { expect, it } from 'vitest';
import type { AttentionItem, AttentionReason } from '@apackdev/sdk/define';
import { createAttention, isWaiting, type WindowAttention } from '../../../../src/features/application/fe/attention.ts';

const item = (id: string, reason: AttentionReason, since: number): AttentionItem => ({
  id,
  reason,
  title: id,
  since,
  open: { type: 'SHOW', id },
});

function start() {
  const told: string[] = [];
  let shown: readonly WindowAttention[] = [];
  const attention = createAttention({ changed: (items) => (shown = items), tell: ({ key }) => told.push(key) });
  return { ...attention, told, keys: () => shown.map(({ key }) => key) };
}

it('lists what waits for the person first, then what failed, then what is done, the longest of each first', () => {
  const list = start();
  list.update('core/threads', [item('done', 'done', 1), item('question', 'question', 30), item('error', 'error', 2)]);
  list.update('core/terminal', [item('blocked', 'waiting', 20), item('permission', 'permission', 40)]);
  expect(list.keys()).toEqual([
    'core/terminal/blocked',
    'core/threads/question',
    'core/terminal/permission',
    'core/threads/error',
    'core/threads/done',
  ]);
  expect(list.items().filter(isWaiting)).toHaveLength(3);
});

it('is what each feature lists now: only that settles one', () => {
  const list = start();
  list.update('core/threads', [item('a', 'question', 1), item('b', 'done', 2)]);
  list.update('core/terminal', [item('a', 'waiting', 3)]);
  list.open('core/threads/a');
  expect(list.keys()).toEqual(['core/threads/a', 'core/terminal/a', 'core/threads/b']);

  list.update('core/threads', [item('b', 'done', 2)]);
  expect(list.keys()).toEqual(['core/terminal/a', 'core/threads/b']);
  list.update('core/terminal', undefined);
  expect(list.keys()).toEqual(['core/threads/b']);
});

it('tells of each once, through a lost connection too, and again of one that needs them anew', () => {
  const list = start();
  list.update('core/threads', [item('a@1', 'question', 1)]);
  list.update('core/threads', [item('a@1', 'question', 1), item('b@1', 'question', 2)]);
  list.update('core/threads', undefined);
  list.update('core/threads', [item('a@1', 'question', 1), item('b@1', 'question', 2)]);
  expect(list.told).toEqual(['core/threads/a@1', 'core/threads/b@1']);
  list.update('core/threads', [item('a@2', 'question', 3)]);
  expect(list.told).toEqual(['core/threads/a@1', 'core/threads/b@1', 'core/threads/a@2']);
});

it('goes through the list from where the person was last, and starts over at its end', () => {
  const list = start();
  expect(list.next()).toBeUndefined();
  const go = () => list.open(list.next()!.key)!.id;
  list.update('core/threads', [item('a', 'question', 1), item('b', 'question', 2), item('c', 'question', 3)]);
  expect([go(), go(), go(), go()]).toEqual(['a', 'b', 'c', 'a']);

  // Chosen in the list, it is where the person was last
  list.open('core/threads/b');
  expect(go()).toBe('c');

  // Settled there, the list starts over at what waits longest
  list.update('core/threads', [item('a', 'question', 1), item('b', 'question', 2)]);
  expect(go()).toBe('a');
});
