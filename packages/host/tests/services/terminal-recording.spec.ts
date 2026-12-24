// What a terminal's recording gives back: its lines to a shell that is started in place of one that ended, and any moment
// of it to whoever looks back. Over the broker the app runs, and looked at as a window does.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FrameUpdate } from '@apackdev/terminal-view';
import { sessionNumber } from '@apackdev/sdk/fe';
import { settles } from '@apackdev/sdk/testing/waiting';
import { findBroker } from '../../src/broker/connection.ts';
import { brokerKey, socketPath } from '../../src/services/terminal.ts';
import { proven, scriptedBroker } from '../_support/scripted-broker.ts';
import { afterwards, holder, ownDataFolder, running, RUNS_SHELLS, service, title } from '../_support/terminal-service.ts';

const folder = ownDataFolder();
let recordings = 0;
/** Where a case's terminal is recorded, which is the broker's to make */
const recording = () => path.join(folder, 'recordings', String((recordings += 1)));

/** What a window that shows this session has on its screen and above it */
async function looksAt(id: string) {
  const { client } = (await findBroker({ socket: socketPath(), key: brokerKey() }))!;
  afterwards(() => client.close());
  const source = await client.attachSession(sessionNumber(id));
  let last: FrameUpdate | undefined;
  source.subscribe({ onFrame: (frame) => (last = frame), onSearchMatches() {}, onSearchDelta() {} });
  return {
    size: () => last?.size,
    reads: (is: (lines: string) => boolean) =>
      settles(async () => {
        const rows = await source.fetchRows(last!.epoch, 0, last!.firstActiveLine + last!.size.rows);
        const lines = rows.map(({ text }) => text.trimEnd()).join('\n');
        if (!is(lines)) throw new Error(`It reads ${JSON.stringify(lines)}`);
        return lines;
      }),
  };
}

describe.skipIf(!RUNS_SHELLS)("a terminal's recording", () => {
  it('brings its lines back in front of the shell that is started in its place', async () => {
    const record = recording();
    const terminals = service();
    const first = holder();
    const before = await terminals.open(
      { ...running(`echo the old one; ${title('ready')}; read rest`), record, restore: true },
      first.listeners,
    );
    expect(before, 'there was nothing to restore').toMatchObject({ recorded: true, restored: false });
    await first.isTitled('ready');
    await before.terminate();

    const after = await terminals.open(
      { ...running('echo the new one; read rest'), cols: 60, rows: 20, record, restore: true },
      holder().listeners,
    );

    expect(after).toMatchObject({ recorded: true, restored: true });
    await (
      await looksAt(after.id)
    ).reads((lines) => lines.includes('the old one') && lines.indexOf('the new one') > lines.indexOf('the old one'));
  });

  it('brings back nothing that the shell before had said of itself', async () => {
    const record = recording();
    const terminals = service();
    const says = (name: string) => running(`printf '\\033]7501;state=done:id=${name}\\033\\\\'; ${title(name)}; read rest`);
    const first = holder();
    const before = await terminals.open({ ...says('old'), record }, first.listeners);
    await first.isTitled('old');
    await before.terminate();

    const heard = holder();
    await terminals.open({ ...says('new'), record, restore: true }, heard.listeners);
    await heard.isTitled('new');
    await heard.hears((event) => event.kind === 'programStatus' && event.record.id === 'new', 'What it is doing');
    expect(heard.events).toHaveLength(2);
  });

  it('is done without when it cannot be read, and when it cannot be written', async () => {
    const terminals = service();
    const garbled = recording();
    fs.mkdirSync(garbled, { recursive: true });
    fs.writeFileSync(path.join(garbled, 'meta.apkm'), 'not a recording');
    // What is no folder can't be made one
    const blocked = recording();
    fs.writeFileSync(blocked, 'a file');

    for (const record of [garbled, blocked]) {
      const heard = holder();
      const session = await terminals.open({ ...running(`${title('runs')}; read rest`), record, restore: true }, heard.listeners);
      await heard.isTitled('runs');
      expect(session, record).toMatchObject({ recorded: false, restored: false });
    }
  });

  it('is looked back through by the clock, while the terminal goes on', async () => {
    const record = recording();
    const terminals = service();
    const heard = holder();
    const started = Date.now();
    const session = await terminals.open(
      { ...running(`echo one; ${title('one')}; read go; echo two; ${title('two')}; read rest`), record },
      heard.listeners,
    );
    await heard.isTitled('one');
    const between = Date.now();
    // The next lines are at a later moment than the last ones, by the clock that both are told by
    await settles(() => expect(Date.now()).toBeGreaterThan(between + 50));
    await session.write('\n');
    await heard.isTitled('two');

    // What was printed last may not have been written yet
    const rewind = await settles(async () => {
      const opened = await terminals.rewind(record);
      if (opened.last > between + 50) return opened;
      await opened.close();
      throw new Error(`It ends ${between + 50 - opened.last} ms too early`);
    });
    expect(rewind.first).toBeGreaterThanOrEqual(started - 1);
    expect(rewind.first).toBeLessThanOrEqual(between);
    expect(rewind.last).toBeLessThanOrEqual(Date.now());
    const window = await looksAt(rewind.id);
    await window.reads((lines) => lines.includes('two'));

    expect(await rewind.seek(between)).toBeLessThanOrEqual(between);
    await window.reads((lines) => lines.includes('one') && !lines.includes('two'));
    expect(await rewind.seek(Number.MAX_SAFE_INTEGER), 'past the end is the end').toBe(rewind.last);
    await window.reads((lines) => lines.includes('two'));

    expect(
      (await terminals.sessions()).map(({ id }) => id),
      'a recording was listed as a terminal',
    ).toEqual([session.id]);
    await rewind.close();
    await rewind.close();
    await session.write('\n');
    await heard.hasEnded();
  });

  it('is not there to be looked back through when nothing was recorded', async () => {
    await expect(service().rewind(recording())).rejects.toThrow();
  });
});

/** The broker says how long a recording is and when it was begun, and not when the first moment was that is left of it */
describe('the moments that a recording runs between', () => {
  const BEGUN = Date.UTC(2026, 0, 2);
  /** Those of a recording that has these files, was begun at `BEGUN` and is a second long */
  const momentsOf = async (record: string, ...files: string[]) => {
    fs.mkdirSync(record, { recursive: true });
    for (const file of files) fs.writeFileSync(path.join(record, file), '');
    const broker = await scriptedBroker(
      socketPath(),
      proven(brokerKey(), ({ kind }) => {
        if (kind === 'rewind') return { kind: 'rewound', session: 1, durationMs: 1_000, atMs: 1_000 };
        if (kind !== 'listSessions') return undefined;
        const size = { cols: 80, rows: 24 };
        const nobody = { alive: false, kept: false, title: '', cwd: null, pid: null, foreground: null, droppedEvents: 0 };
        return { kind: 'sessionsList', sessions: [{ id: 1, size, rewound: true, createdMs: BEGUN, ...nobody }] };
      }),
    );
    afterwards(() => broker.close());
    const { first, last } = await service().rewind(record);
    return { first, last };
  };

  it('are counted from when it was begun, however late its first file was made', async () => {
    const moments = await momentsOf(recording(), 'meta.apkm', 'seg-000001.apks', 'seg-000002.apks');
    expect(moments).toEqual({ first: BEGUN, last: BEGUN + 1_000 });
  });

  it('are counted from its oldest file once the first is gone', async () => {
    const record = recording();
    const { first, last } = await momentsOf(record, 'meta.apkm', 'seg-000002.apks', 'seg-000003.apks');
    expect(first).toBe(Math.round(fs.statSync(path.join(record, 'seg-000002.apks')).birthtimeMs));
    expect(last - first).toBe(1_000);
  });
});
