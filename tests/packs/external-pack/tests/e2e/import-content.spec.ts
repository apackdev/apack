// What this pack brings as data (`content`), imported again on purpose, as Settings does it: its built content, seen first by
// its content.json, brought in without one of its kinds, then once more keeping what is there.
import * as path from 'node:path';
import { test, expect } from '@apackdev/testing';

const directory = path.resolve(import.meta.dirname, '../../dist/runtime/content');

test("shows what a pack's content holds, and imports what is chosen of it", async ({ app }) => {
  expect(await app.ask('host/packs', 'previewContent', { directory })).toEqual({
    ok: true,
    value: {
      directory,
      packId: 'e2e-fixture',
      content: { 'memos': [{ key: 'Written memo' }], 'quick-memos': [{ key: 'Quick: Written by a compiler module' }] },
      unavailable: [],
    },
  });

  const importMemos = (mode: 'replace-on-collision' | 'keep-existing') =>
    app.ask('host/packs', 'importContent', { directory, include: { 'memos': null, 'quick-memos': [] }, mode });
  const imported = await importMemos('replace-on-collision');
  if (!imported.ok) throw new Error(imported.failure.message);
  const { memos, 'quick-memos': others } = imported.value.result;
  // Whether it was there before is up to the cases that ran in this app
  expect(memos.created + memos.updated + memos.skipped).toBe(1);
  expect(others).toEqual({ created: 0, updated: 0, skipped: 0 });

  expect(await importMemos('keep-existing')).toMatchObject({
    ok: true,
    value: { result: { memos: { created: 0, updated: 0, skipped: 1 } }, errors: [] },
  });
});
