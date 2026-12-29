// The app's data is replaced by a backup's while terminals are open. A shell is a program of the person's and no part of
// that data, so its terminal stays as it is and has its row again, by which the next start finds it. What only the backup
// has comes back as at a start.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { resetTestData, startApp, type TestApp } from '@apackdev/tools/testing/harness';
import { destroy, newId, query, transact } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
import { defaultShell } from '#features/terminal/be/known-shells.ts';
import { terminalCommands, terminalQueries } from '#features/terminal/be/repository/index.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';
import { answered } from '../../../_support/asks.ts';
import { recordingBroker, type RecordingBroker } from './_support/recording-broker.ts';

let app: TestApp;
let broker: RecordingBroker;
beforeEach(async () => {
  broker = recordingBroker({ pidBase: 8000 });
  app = await startApp({ systems: ['terminal'] });
  await app.connect();
});
afterEach(async () => {
  await app.stop();
  resetTestData();
});

const list = () => answered<TerminalInfo[]>(app.ask('terminal', 'LIST'));
const open = (args: object = {}) => answered<TerminalInfo>(app.ask('terminal', 'CREATE', args));
const rows = () => terminalQueries.all().map(({ id }) => id);

/** Puts what `restored` writes in the place of every terminal's row, as a restore does */
async function restore(restored: () => void = () => {}, by = 'restore') {
  transact(() => {
    for (const id of query.of('Terminal').ids()) destroy(id);
    restored();
  });
  await app.send('terminal', { type: 'DATA_REPLACED', by });
  await settles(() => expect(app.system('terminal').read().at).toBe('ready'));
}

describe('a terminal that is open', () => {
  it('goes on with the same shell, and has a row that says all it said before', async () => {
    const { id } = await open({ title: 'Work' });
    await answered(app.ask('terminal', 'RENAME', { terminalId: id, customTitle: 'Mine' }));
    broker.happens('broker-1', { kind: 'cwdChanged', cwd: '/tmp' });
    await settles(() => expect(terminalQueries.byId(id)).toMatchObject({ cwd: '/tmp' }));
    const { createdAt: _made, updatedAt: _changed, ...before } = terminalQueries.byId(id)!;
    const shown = await list();

    await restore();

    expect(await list()).toEqual(shown);
    expect(terminalQueries.byId(id)).toMatchObject(before);
    expect([broker.opened.length, broker.terminated.length, broker.live]).toEqual([1, 0, ['broker-1']]);
  });

  it('says what it is now, where the backup has it as it was', async () => {
    const { id } = await open({ title: 'Work' });
    await restore(() => {
      terminalCommands.create({ id, title: 'Before', shell: defaultShell(), cwd: '/usr', session: 'broker-of-then' });
    });
    expect(terminalQueries.byId(id)).toMatchObject({ title: 'Work', session: 'broker-1' });
    expect([broker.opened.length, broker.adopted]).toEqual([1, []]);
  });

  it('stays without a shell when its shell had ended, to be started again', async () => {
    const { id } = await open();
    broker.endShell('broker-1', 139);
    await app.nextEmit('code', 'terminal.CRASHED');
    await restore();
    expect(await list()).toEqual([expect.objectContaining({ id, active: false, exited: { code: 139 } })]);
    expect(rows()).toEqual([id]);
    expect(broker.opened).toHaveLength(1);
  });

  it('stays though the target it runs on is not among the settings that were restored', async () => {
    settingsOf('terminal').set({ path: ['targets'], value: [{ id: 'box', label: 'Box', command: 'ssh box' }] });
    const { id } = await open({ target: 'box' });
    settingsOf('terminal').set({ path: ['targets'], value: [] });
    await restore();
    expect(rows()).toEqual([id]);
    expect(broker.live).toEqual(['broker-1']);
  });

  it('leaves no row after a reset, which it is ended by when the app starts again', async () => {
    await open();
    await restore(undefined, 'reset');
    expect(rows()).toEqual([]);
    expect(broker.live).toEqual(['broker-1']);
  });
});

it('one that only the backup has comes back, in every window', async () => {
  const mine = await open();
  await app.nextEmit('code', 'terminal.CREATED');
  const theirs = newId('Terminal');
  await restore(() => {
    terminalCommands.create({ id: theirs, title: 'Theirs', shell: defaultShell(), cwd: '/tmp' });
  });

  expect((await app.nextEmit('code', 'terminal.CREATED')).data).toEqual({ terminalId: theirs });
  expect(await list()).toEqual([
    expect.objectContaining({ id: mine.id, session: 'broker-1' }),
    expect.objectContaining({ id: theirs, session: 'broker-2', cwd: '/tmp' }),
  ]);
  expect(broker.live).toEqual(['broker-1', 'broker-2']);
});

it('one that is closed while the data is replaced stays closed', async () => {
  const { id } = await open();
  const closing = app.ask('terminal', 'CLOSE', { terminalId: id });
  await restore(() => {
    terminalCommands.create({ id, title: 'Work', shell: defaultShell(), cwd: '/tmp' });
  });
  await closing;
  await settles(async () => expect(await list()).toEqual([]));
  expect(rows()).toEqual([]);
  expect(broker.opened).toHaveLength(1);
});
