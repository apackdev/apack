// What of a terminal outlasts the shell under it: its screen, in a recording the next shell starts under
// and a window can look back through; and the shell itself, where it was asked to keep running.
//
// The host's terminal service is stood in for, so what is pinned here is the app's half: which sessions
// are opened recorded and which begin from a recording, who is told a terminal is kept, and that a
// recording opened by a window is closed when that window is not there to look at it.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetTestData, startApp, takeSystemErrors } from '@apackdev/tools/testing/harness';
import { recordingBroker } from './_support/recording-broker.ts';
import { settingsOf } from '#generated/settings.ts';
import { terminalCommands, terminalQueries } from '#features/terminal/be/repository/index.ts';
import { recordingFor } from '#features/terminal/be/sessions.ts';
import { services } from '@apackdev/sdk/services';
import type { IdOf } from '@apackdev/sdk/define';
import { newId } from '#generated/ears.ts';
import { defaultShell } from '#features/terminal/be/known-shells.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';
import { answered } from '../../../_support/asks.ts';

const WINDOW = 'c-main';

type App = Awaited<ReturnType<typeof startApp>>;

async function started(beforeStart?: (broker: ReturnType<typeof recordingBroker>) => Promise<void> | void) {
  const broker = recordingBroker({ pidBase: 5000 });
  await beforeStart?.(broker);
  const app = await startApp({ systems: ['terminal'] });
  await app.connect();
  return { app, broker };
}

async function created(app: App, title = 'one'): Promise<TerminalInfo> {
  const opened = await answered<TerminalInfo>(app.ask('terminal', 'CREATE', { title }, { client: WINDOW }));
  await app.settle();
  return opened;
}

afterEach(() => {
  resetTestData();
  fs.rmSync(recordingsFolder(), { recursive: true, force: true });
});

const recordingsFolder = () => path.dirname(recordingFor('a-terminal'));

/** Something in `folder`, as a session that was recorded there leaves it */
function aRecordingIn(folder: string) {
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, '0.log'), 'what its shell printed');
}

/** A row as the run before this one left it, naming the session it had if it had one, and whether that was recorded */
function aRowNaming(session?: string, recorded?: boolean) {
  const id = newId('Terminal');
  terminalCommands.create({
    id,
    title: 'from before',
    shell: defaultShell(),
    cwd: '/tmp',
    ...(session && { session }),
    ...(recorded !== undefined && { recorded }),
  });
  return id;
}

describe("a terminal's recording", () => {
  it('is where a new terminal is recorded, and what the shell that replaces it starts under', async () => {
    const { app, broker } = await started();
    const terminal = await created(app);
    const first = broker.opened[0]!.options;
    expect(first.record, 'named for the terminal, so the shell after this one finds it').toContain(terminal.id);
    expect(first.restore).toBe(false);

    await answered(app.ask('terminal', 'RESTART', { terminalId: terminal.id }, { client: WINDOW }));
    await app.nextEmit('code', 'terminal.RESTARTED');
    expect(broker.opened[1]!.options).toMatchObject({ record: first.record, restore: true });
    await app.stop();
  });

  it('is what a terminal restored at the next start begins from', async () => {
    let id!: string;
    const { app, broker } = await started(() => {
      // The app quit: the session went with it, and the row is what is left
      id = aRowNaming();
    });
    await answered<TerminalInfo[]>(app.ask('terminal', 'LIST', {}, { client: WINDOW }));
    const restored = broker.opened.filter(({ options }) => options.record?.includes(id));
    expect(
      restored.map(({ options }) => options.restore),
      'a new shell on an empty screen',
    ).toEqual([true]);
    await app.stop();
  });

  it('is not kept where terminals are not restored', async () => {
    const { app, broker } = await started();
    settingsOf('code').set({ path: ['restoreTerminals'], value: false });
    await created(app);
    expect(broker.opened[0]!.options.record, 'recorded though nothing would read it back').toBeUndefined();
    await app.stop();
  });

  it('goes when the terminal is closed', async () => {
    const { app, broker } = await started();
    const terminal = await created(app);
    await created(app, 'two');
    const recording = broker.opened[0]!.options.record!;
    const ofTheOther = broker.opened[1]!.options.record!;
    for (const folder of [recording, ofTheOther]) aRecordingIn(folder);

    await answered(app.ask('terminal', 'CLOSE', { terminalId: terminal.id }, { client: WINDOW }));
    await app.nextEmit('code', 'terminal.CLOSED');

    await vi.waitFor(() => expect(fs.existsSync(recording)).toBe(false));
    expect(fs.existsSync(ofTheOther), 'the recording of a terminal that is open went with it').toBe(true);
    await app.stop();
  });

  it.each([true, false])('is all that is with the recordings after a start, restoring terminals or not: %s', async (restoring) => {
    let id!: string;
    const { app } = await started(() => {
      settingsOf('code').set({ path: ['restoreTerminals'], value: restoring });
      id = aRowNaming();
      aRecordingIn(recordingFor(id));
      // What a terminal left that was closed while nobody could remove it, and a file that is no recording
      aRecordingIn(recordingFor('Terminal-closed'));
      fs.writeFileSync(`${recordingFor(id)}.recording`, 'as an older apack kept them');
    });
    await vi.waitFor(() => expect(fs.readdirSync(recordingsFolder())).toEqual([id]));
    expect(fs.readdirSync(recordingFor(id)), 'what it holds').not.toEqual([]);
    await app.stop();
  });

  it('can be looked back through once its session is taken up again, which does not say that it has one', async () => {
    let recordedId!: string;
    let otherId!: string;
    const { app } = await started(async () => {
      const recorded = await services.terminal.open({ cols: 80, rows: 24 }, { onExit() {} });
      const other = await services.terminal.open({ cols: 80, rows: 24 }, { onExit() {} });
      recordedId = aRowNaming(recorded.id, true);
      otherId = aRowNaming(other.id, false);
    });

    const listed = await answered<TerminalInfo[]>(app.ask('terminal', 'LIST', {}, { client: WINDOW }));
    expect(listed.find(({ id }) => id === recordedId)?.recorded).toBe(true);
    expect(listed.find(({ id }) => id === otherId)?.recorded).toBeUndefined();
    expect(await app.ask('terminal', 'REWIND', { terminalId: recordedId }, { client: WINDOW })).toMatchObject({ ok: true });
    await app.stop();
  });

  it('is noted in the row of the terminal, for the run that takes its session up', async () => {
    const { app } = await started();
    const terminal = await created(app);
    expect(terminalQueries.byId(terminal.id as IdOf)?.recorded).toBe(true);

    settingsOf('code').set({ path: ['restoreTerminals'], value: false });
    await answered(app.ask('terminal', 'RESTART', { terminalId: terminal.id }, { client: WINDOW }));
    expect(terminalQueries.byId(terminal.id as IdOf)?.recorded, 'the shell that replaced it is not recorded').toBe(false);
    await app.stop();
  });
});

describe('a terminal asked to keep running', () => {
  it('has its session kept, and every window is told', async () => {
    const { app, broker } = await started();
    const terminal = await created(app);
    await answered(app.ask('terminal', 'KEEP', { terminalId: terminal.id, kept: true }, { client: WINDOW }));
    expect(await app.nextEmit('code', 'terminal.KEPT')).toMatchObject({ data: { terminalId: terminal.id, kept: true } });
    expect(broker.kept).toEqual([broker.opened[0]!.id]);

    const listed = await answered<TerminalInfo[]>(app.ask('terminal', 'LIST', {}, { client: WINDOW }));
    expect(listed.find(({ id }) => id === terminal.id)?.kept).toBe(true);

    await answered(app.ask('terminal', 'KEEP', { terminalId: terminal.id, kept: false }, { client: WINDOW }));
    await app.nextEmit('code', 'terminal.KEPT');
    expect(broker.kept).toEqual([]);
    await app.stop();
  });

  it('is taken up again at the next start as the kept terminal it was', async () => {
    let keptId!: string;
    let otherId!: string;
    const { app, broker } = await started(async () => {
      // Two sessions the last run left running, one of them asked to be
      const keptOn = await services.terminal.open({ cols: 80, rows: 24 }, { onExit() {} });
      await keptOn.keep(true);
      const other = await services.terminal.open({ cols: 80, rows: 24 }, { onExit() {} });
      keptId = aRowNaming(keptOn.id);
      otherId = aRowNaming(other.id);
    });

    const listed = await answered<TerminalInfo[]>(app.ask('terminal', 'LIST', {}, { client: WINDOW }));
    expect(broker.opened, 'a shell was started beside one that kept running').toHaveLength(2);
    expect(listed.find(({ id }) => id === keptId)?.kept).toBe(true);
    expect(listed.find(({ id }) => id === otherId)?.kept).toBeUndefined();
    await app.stop();
  });

  it('keeps the shell that replaces its own running too', async () => {
    const { app, broker } = await started();
    const terminal = await created(app);
    await answered(app.ask('terminal', 'KEEP', { terminalId: terminal.id, kept: true }, { client: WINDOW }));
    await app.nextEmit('code', 'terminal.KEPT');

    await answered(app.ask('terminal', 'RESTART', { terminalId: terminal.id }, { client: WINDOW }));
    const restarted = (await app.nextEmit('code', 'terminal.RESTARTED')).data as TerminalInfo;
    await app.settle();

    expect(restarted.kept).toBe(true);
    expect(broker.kept, 'the terminal is shown as kept over a shell that ends with the app').toContain(broker.opened[1]!.id);
    await app.stop();
  });

  it('is told to every window also when the one that asked is gone by the time it is kept', async () => {
    const asked = Promise.withResolvers<void>();
    const keeps = Promise.withResolvers<void>();
    const broker = recordingBroker({
      beforeKeep: () => {
        asked.resolve();
        return keeps.promise;
      },
    });
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();
    const terminal = await created(app);

    const leaving = app.ask('terminal', 'KEEP', { terminalId: terminal.id, kept: true }, { client: WINDOW });
    await asked.promise;
    await app.endConnection(WINDOW);
    expect(await leaving).toMatchObject({ ok: false });
    keeps.resolve();
    expect(await app.nextEmit('code', 'terminal.KEPT')).toMatchObject({ data: { terminalId: terminal.id, kept: true } });
    expect(broker.kept).toEqual([terminal.session]);
    await app.stop();
  });

  it('is shown as one that ends with the app when the shell that replaces its own could not be kept', async () => {
    const { app, broker } = await started();
    const terminal = await created(app);
    await answered(app.ask('terminal', 'KEEP', { terminalId: terminal.id, kept: true }, { client: WINDOW }));
    await app.nextEmit('code', 'terminal.KEPT');

    broker.refuseKeep();
    await answered(app.ask('terminal', 'RESTART', { terminalId: terminal.id }, { client: WINDOW }));
    expect(await app.nextEmit('code', 'terminal.KEPT')).toMatchObject({ data: { terminalId: terminal.id, kept: false } });
    const [listed] = await answered<TerminalInfo[]>(app.ask('terminal', 'LIST', {}, { client: WINDOW }));
    expect(listed?.kept).toBeUndefined();
    await app.stop();
  });

  it('is refused where terminals are not restored, there being nothing that would find the shell again', async () => {
    const { app, broker } = await started();
    settingsOf('code').set({ path: ['restoreTerminals'], value: false });
    const terminal = await created(app);
    expect(terminal.recorded).toBeUndefined();

    expect(await app.ask('terminal', 'KEEP', { terminalId: terminal.id, kept: true }, { client: WINDOW })).toMatchObject({
      ok: false,
      failure: { message: expect.stringContaining('turn on “Restore terminals on startup”') },
    });
    expect(takeSystemErrors(), "the refusal is the asker's to show, and is told to nobody else").toEqual([]);
    expect(broker.kept).toEqual([]);
    await app.stop();
  });

  it('has its shell ended at the next start when no terminal takes it up', async () => {
    let orphanId!: string;
    const { app, broker } = await started(async () => {
      // Two shells left running: one a row still names, one whose terminal is gone
      const claimed = await services.terminal.open({ cols: 80, rows: 24 }, { onExit() {} });
      await claimed.keep(true);
      const orphan = await services.terminal.open({ cols: 80, rows: 24 }, { onExit() {} });
      await orphan.keep(true);
      orphanId = orphan.id;
      aRowNaming(claimed.id);
    });

    await vi.waitFor(() => expect(broker.terminated, 'a shell nothing can reach was left running').not.toEqual([]));
    await app.settle();
    expect(broker.terminated, 'one that a terminal shows was ended').toEqual([orphanId]);
    await app.stop();
  });

  it('refuses for a terminal that is not there, to the window that asked', async () => {
    const { app } = await started();
    expect(await app.ask('terminal', 'KEEP', { terminalId: 'Terminal:none', kept: true }, { client: WINDOW })).toMatchObject({
      ok: false,
      failure: { message: "This terminal isn't running" },
    });
    expect(takeSystemErrors(), "the refusal is the asker's to show, and is told to nobody else").toEqual([]);
    await app.stop();
  });
});

describe('looking back through a terminal', () => {
  it('opens its recording for the window that asked, shows the moment asked for, and closes', async () => {
    const { app, broker } = await started();
    const terminal = await created(app);
    const rewound = await app.ask('terminal', 'REWIND', { terminalId: terminal.id }, { client: WINDOW });
    expect(rewound).toEqual({ ok: true, value: { terminalId: terminal.id, session: 'rewind-1', first: 1_000, last: 9_000 } });
    expect(broker.rewound[0]?.recording).toBe(broker.opened[0]!.options.record);

    expect(
      await app.ask('terminal', 'REWIND_SEEK', { session: 'rewind-1', at: 50_000 }, { client: WINDOW }),
      'held to what the recording covers',
    ).toEqual({ ok: true, value: { session: 'rewind-1', at: 9_000 } });

    await app.send('terminal', { type: 'REWIND_CLOSE', session: 'rewind-1' }, { client: WINDOW });
    await app.settle();
    expect(broker.rewound[0]!.closed).toBe(true);
    // And the terminal it was a recording of was never touched
    expect(broker.terminated).toEqual([]);
    await app.stop();
  });

  it('says so when there is no recording to open', async () => {
    const { app, broker } = await started();
    const terminal = await created(app);
    broker.refuseRewind();
    expect(await app.ask('terminal', 'REWIND', { terminalId: terminal.id }, { client: WINDOW })).toMatchObject({
      ok: false,
      failure: { kind: 'failed' },
    });
    expect(takeSystemErrors(), "the refusal is the asker's to show, and is told to nobody else").toEqual([]);
    await app.stop();
  });

  it('closes the recording a window was looking at when that window opens another', async () => {
    const { app, broker } = await started();
    const [one, two] = [await created(app, 'one'), await created(app, 'two')];
    await answered(app.ask('terminal', 'REWIND', { terminalId: one.id }, { client: WINDOW }));
    await answered(app.ask('terminal', 'REWIND', { terminalId: two.id }, { client: WINDOW }));
    await app.settle();

    expect(broker.rewound.map(({ closed }) => closed)).toEqual([true, false]);
    await app.stop();
  });

  it('closes a recording whose window has gone', async () => {
    const { app, broker } = await started();
    const terminal = await created(app);
    await answered(app.ask('terminal', 'REWIND', { terminalId: terminal.id }, { client: WINDOW }));
    await app.endConnection('c-another');
    await app.settle();
    expect(broker.rewound[0]!.closed, 'closed for a window that never opened it').toBe(false);
    await app.endConnection(WINDOW);
    await app.settle();
    expect(broker.rewound[0]!.closed).toBe(true);
    await app.stop();
  });
});
