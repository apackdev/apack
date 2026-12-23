// What the window tells and asks, in order, whatever draws it
import { expect, it, vi } from 'vitest';
import { confirm } from '@apackdev/sdk/fe';
import { unbindFeHost } from '@apackdev/sdk/runtime/internals';
import { bindRendererHost } from '@/runtime';
import { createPrompts, windowPrompts } from '@/runtime/prompts';

vi.mock('@/transport', () => ({ windowTransport: {} }));

const remove = { title: 'Delete the note?', action: 'Delete' };
const rename = { title: 'Rename the note', action: 'Rename' };

it('holds one question open at a time, in the order they were asked', async () => {
  const prompts = createPrompts();
  const removed = prompts.confirm(remove);
  const renamed = prompts.ask(rename);
  const [first, second] = prompts.asked;
  expect(first).toMatchObject({ kind: 'confirm', ...remove });
  expect(second).toMatchObject({ kind: 'ask', ...rename });

  if (first.kind === 'confirm') first.settle(true);
  await expect(removed).resolves.toBe(true);
  expect(prompts.asked).toEqual([second]);
  if (second.kind === 'ask') second.settle('Groceries');
  await expect(renamed).resolves.toBe('Groceries');
  expect(prompts.asked).toEqual([]);
});

it('answers what is open, what waits and what is asked later as backed out of once the shell has stopped', async () => {
  const prompts = createPrompts();
  const answers = [prompts.confirm(remove), prompts.ask(rename)];
  prompts.close();
  await expect(Promise.all([...answers, prompts.confirm(remove), prompts.ask(rename)])).resolves.toEqual([
    false,
    undefined,
    false,
    undefined,
  ]);
  expect(prompts.asked).toEqual([]);
});

it('shows what is said again once, as the last thing said, and no more notices than a window has room for', () => {
  const prompts = createPrompts();
  const titles = () => prompts.notices.map(({ title }) => title);
  const first = { kind: 'error' as const, title: 'Couldn’t save', action: { label: 'Retry', run: vi.fn() } };
  prompts.notify(first);
  prompts.notify({ kind: 'info', title: 'Synced' });
  prompts.notify({ ...first });
  expect(titles()).toEqual(['Synced', 'Couldn’t save']);
  prompts.notify({ kind: 'error', title: 'Couldn’t save', text: 'The disk is full' });
  expect(titles()).toHaveLength(3);

  for (const title of ['1', '2', '3', '4']) prompts.notify({ kind: 'info', title });
  expect(titles()).toEqual(['Couldn’t save', '1', '2', '3', '4']);
  prompts.dismiss(prompts.notices[1]);
  expect(titles()).toEqual(['Couldn’t save', '2', '3', '4']);
});

it('answers what a surface still asks when the window’s page goes', async () => {
  bindRendererHost(() => undefined);
  const removed = confirm(remove);
  expect(windowPrompts.asked).toHaveLength(1);
  window.dispatchEvent(new Event('pagehide'));
  await expect(removed).resolves.toBe(false);
  unbindFeHost();
});
