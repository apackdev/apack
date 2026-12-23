// What the terminals' programs want of the person, as the attention list has it: a program that can't go on without them
// for as long as that is so, and one that finished or failed until they have looked.
import { beforeEach, expect, it } from 'vitest';
import type { AttentionItem } from '@apackdev/sdk/define';
import type { ProgramStatusRecord } from '@apackdev/sdk/services';
import { aTerminal, record, running, stopsAfterEach, WINDOW } from './_support/statuses.ts';

stopsAfterEach();

let terminal: Awaited<ReturnType<typeof aTerminal>>;
let listed: () => AttentionItem[];
beforeEach(async () => {
  terminal = await aTerminal();
  const following = running.app!.watchView<AttentionItem[]>('terminal', 'attention');
  await following.next();
  listed = () => {
    const latest = following.updates.at(-1);
    if (!latest?.ok) throw new Error('What needs the person could not be read');
    return latest.value;
  };
});

/** Its programs say that this is what they are doing now, and this alone */
async function says(...statuses: Partial<ProgramStatusRecord>[]) {
  terminal.broker.happens(terminal.session, { kind: 'programStatus', statuses: statuses.map(record) });
  await running.app!.settle();
}
const reasons = () => listed().map(({ reason }) => reason);
const look = async () => {
  await running.app!.send('terminal', { type: 'STATUS_SEEN', terminalId: terminal.terminalId }, { client: WINDOW });
  await running.app!.settle();
};

it('has a program that waits for them, with what for, and leads to its terminal', async () => {
  await running.app!.ask('terminal', { type: 'RENAME', terminalId: terminal.terminalId, customTitle: 'Deploys' }, { client: WINDOW });
  await says({ state: 'blocked', kind: 'permission', title: 'Release', message: 'Push the tag?', sinceMs: 5_000 });
  expect(listed()).toEqual([
    {
      id: expect.any(String),
      reason: 'permission',
      title: 'Deploys, codex',
      detail: 'Release · Push the tag?',
      since: 5_000,
      surface: 'code',
      open: { type: 'SHOW_TERMINAL', terminalId: terminal.terminalId },
    },
  ]);
});

it('has each of them for its own reason, and none that is at work or at rest', async () => {
  await says(
    { id: 'a', state: 'blocked', kind: 'question' },
    { id: 'b', state: 'blocked', kind: 'auth' },
    { id: 'c', state: 'blocked', app: null },
    { id: 'd' },
    { id: 'e', state: 'idle' },
  );
  expect(reasons()).toEqual(['question', 'auth', 'waiting']);
  expect(listed()[2]!.title, 'one that doesn’t say what it is').not.toContain('codex');
});

it('has one that waits until it no longer does, looked at or not', async () => {
  await says({ state: 'blocked', kind: 'permission' });
  await look();
  expect(reasons()).toEqual(['permission']);
  await says({ changed: 2 });
  expect(reasons()).toEqual([]);
});

it.each(['done', 'error'] as const)('has one that is %s until they have looked', async (state) => {
  await says({ state });
  expect(reasons()).toEqual([state]);
  await look();
  expect(reasons()).toEqual([]);
});

it('has nothing that is said in the name of a program that isn’t the one in front', async () => {
  await says({ state: 'blocked', kind: 'permission', confirmed: 'mismatched' }, { id: 'real', state: 'error', confirmed: 'unknown' });
  expect(reasons()).toEqual(['error']);
});

it('has another item each time a program comes to need them, and the same one while it says more of it', async () => {
  const ids: string[] = [];
  const next = async (said: Partial<ProgramStatusRecord>) => {
    await says(said);
    ids.push(...listed().map(({ id }) => id));
  };
  await next({ state: 'blocked', kind: 'question', message: 'Which one?', changed: 1, sinceMs: 1_000 });
  await next({ state: 'blocked', kind: 'question', message: 'Which one? (1 of 2)', changed: 2, sinceMs: 1_000 });
  await next({ state: 'blocked', kind: 'permission', changed: 3, sinceMs: 1_000 });
  await next({ changed: 4, sinceMs: 2_000 });
  await next({ state: 'blocked', kind: 'permission', changed: 5, sinceMs: 3_000 });
  expect(ids).toHaveLength(4);
  expect(new Set(ids).size).toBe(3);
  expect(ids[0]).toBe(ids[1]);
});

it('has nothing of a terminal that was closed', async () => {
  await says({ state: 'done' });
  terminal.broker.endShell(terminal.session, 1);
  await running.app!.settle();
  expect(reasons(), 'its shell failed, and what it finished is still to be looked at').toEqual(['done']);
  await running.app!.ask('terminal', { type: 'CLOSE', terminalId: terminal.terminalId }, { client: WINDOW });
  await running.app!.settle();
  expect(reasons()).toEqual([]);
});
