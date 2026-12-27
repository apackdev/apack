// Which moments a recording runs between, by the clock. The broker says how long one is and when it was begun, and not when
// the first moment was that is left of it, so its answers are scripted here and the recording is files with the right names.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { brokerKey, socketPath } from '../../src/services/terminal.ts';
import { proven, scriptedBroker } from '../_support/scripted-broker.ts';
import { afterwards, ownDataFolder, service } from '../_support/terminal-service.ts';

const folder = ownDataFolder();
const BEGUN = Date.UTC(2026, 0, 2);

/** Those of a recording that has these files, was begun at `BEGUN` and is a second long */
async function momentsOf(record: string, ...files: string[]) {
  fs.mkdirSync(record);
  for (const file of files) fs.writeFileSync(path.join(record, file), '');
  const broker = await scriptedBroker(
    socketPath(),
    proven(brokerKey(), ({ kind }) => {
      if (kind === 'rewind') return { kind: 'rewound', session: 1, durationMs: 1_000, atMs: 1_000 };
      if (kind !== 'listSessions') return undefined;
      const size = { cols: 80, rows: 24 };
      const nobody = {
        alive: false,
        kept: false,
        title: '',
        cwd: null,
        pid: null,
        foreground: null,
        droppedEvents: 0,
        recording: 'off' as const,
      };
      return { kind: 'sessionsList', sessions: [{ id: 1, size, rewound: true, createdMs: BEGUN, ...nobody }] };
    }),
  );
  afterwards(() => broker.close());
  const { first, last } = await service().rewind(record);
  return { first, last };
}

it('counts from when it was begun, however late its first file was made', async () => {
  const moments = await momentsOf(path.join(folder, 'whole'), 'meta.apkm', 'seg-000001.apks', 'seg-000002.apks');
  expect(moments).toEqual({ first: BEGUN, last: BEGUN + 1_000 });
});

it('counts from its oldest file once the first is gone', async () => {
  const record = path.join(folder, 'without its beginning');
  const { first, last } = await momentsOf(record, 'meta.apkm', 'seg-000002.apks', 'seg-000003.apks');
  expect(first).toBe(Math.round(fs.statSync(path.join(record, 'seg-000002.apks')).birthtimeMs));
  expect(last - first).toBe(1_000);
});
