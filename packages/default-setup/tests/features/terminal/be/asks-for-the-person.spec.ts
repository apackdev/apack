// What the terminals' programs want of the person, as the attention list has it: a program that can't go on without them
// for as long as that is so, and one that finished or failed until they have looked.
import { beforeEach, expect, it } from 'vitest';
import type { AttentionItem } from '@apackdev/sdk/define';
import type { ProgramStatusRecord } from '@apackdev/sdk/services';
import { settles } from '@apackdev/sdk/testing';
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
const says = (...statuses: Partial<ProgramStatusRecord>[]) => terminal.broker.programsSay(terminal.session, statuses.map(record));
const look = () => running.app!.send('terminal', { type: 'STATUS_SEEN', terminalId: terminal.terminalId }, { client: WINDOW });
/** The list comes to have these, for these reasons */
const comesToHave = (...reasons: string[]) => settles(() => expect(listed().map(({ reason }) => reason)).toEqual(reasons));

it('has a program that waits for them, with what for, and leads to its terminal', async () => {
  await running.app!.ask('terminal', 'RENAME', { terminalId: terminal.terminalId, customTitle: 'Deploys' }, { client: WINDOW });
  says({ state: 'blocked', kind: 'permission', title: 'Release', message: 'Push the tag?', sinceMs: 5_000 });
  await comesToHave('permission');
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
  says(
    { id: 'a', state: 'blocked', kind: 'question' },
    { id: 'b', state: 'blocked', kind: 'auth' },
    { id: 'c', state: 'blocked', app: null },
    { id: 'd' },
    { id: 'e', state: 'idle' },
  );
  await comesToHave('question', 'auth', 'waiting');
  expect(listed()[2]!.title, 'one that doesn’t say what it is').not.toContain('codex');
});

it('has one that waits until it no longer does, looked at or not', async () => {
  says({ state: 'blocked', kind: 'permission' });
  await comesToHave('permission');
  await look();
  await running.app!.settle();
  await comesToHave('permission');
  says({ changed: 2 });
  await comesToHave();
});

it.each(['done', 'error'] as const)('has one that is %s until they have looked', async (state) => {
  says({ state });
  await comesToHave(state);
  await look();
  await comesToHave();
});

it('has nothing that is said in the name of a program that isn’t the one in front', async () => {
  says({ state: 'blocked', kind: 'permission', confirmed: 'mismatched' }, { id: 'real', state: 'error', confirmed: 'unknown' });
  await comesToHave('error');
});

it('has another item each time a program comes to need them, and the same one while it says more of it', async () => {
  const ids: string[] = [];
  // Each says something else, by which the list is that of these words and not of the ones before
  const next = async (said: Partial<ProgramStatusRecord>, details: string[]) => {
    says(said);
    await settles(() => expect(listed().map(({ detail }) => detail)).toEqual(details));
    ids.push(...listed().map(({ id }) => id));
  };
  await next({ state: 'blocked', kind: 'question', message: 'Which one?', changed: 1, sinceMs: 1_000 }, ['Which one?']);
  await next({ state: 'blocked', kind: 'question', message: 'Which? (1 of 2)', changed: 2, sinceMs: 1_000 }, ['Which? (1 of 2)']);
  await next({ state: 'blocked', kind: 'permission', message: 'Push?', changed: 3, sinceMs: 1_000 }, ['Push?']);
  await next({ changed: 4, sinceMs: 2_000 }, []);
  await next({ state: 'blocked', kind: 'permission', message: 'And now?', changed: 5, sinceMs: 3_000 }, ['And now?']);
  expect(ids).toHaveLength(4);
  expect(new Set(ids).size).toBe(3);
  expect(ids[0]).toBe(ids[1]);
});

it('has nothing of a terminal that was closed', async () => {
  says({ state: 'done' });
  terminal.broker.endShell(terminal.session, 1);
  await running.app!.nextEmit('code', 'terminal.CRASHED');
  await running.app!.settle();
  // Its shell failed, and what it finished is still to be looked at
  await comesToHave('done');
  await running.app!.ask('terminal', 'CLOSE', { terminalId: terminal.terminalId }, { client: WINDOW });
  await comesToHave();
});
