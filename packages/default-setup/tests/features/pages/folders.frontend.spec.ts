// What a window knows of the folders on disk that are open in it.
import type { Outcome } from '@apackdev/state';
import { effectScope, ref, shallowRef, type EffectScope } from 'vue';
import { afterEach, expect, it } from 'vitest';
import type { DiskEntry } from '#features/pages/disk.ts';
import type { PageId } from '#features/pages/entities.ts';
import type { PageFile } from '#features/pages/files.ts';
import { useFolders } from '#features/pages/fe/folders.ts';
import { treeOf } from '#features/pages/tree.ts';

type Listed = Outcome<DiskEntry[], { kind: string; message: string }>;

let scope: EffectScope;
afterEach(() => scope.stop());

const DISK = 'Document-disk' as PageId;
const top: PageFile = { id: DISK, file: '' };
const sub: PageFile = { id: DISK, file: 'sub' };
const entry = (file: string): DiskEntry => ({ file, name: file, kind: 'markdown', path: `/disk/${file}` });
const holds = (...files: string[]): Listed => ({ ok: true, value: files.map(entry) });

/** A window with the folder `top` open, and what it asked the disk, each answered when the spec says */
function openWindow() {
  const open = shallowRef<PageFile[]>([top]);
  const page = ref({ path: '/disk', fileChanges: 0 });
  const asked: { file: string; answer(listed: Listed): Promise<void> }[] = [];
  scope = effectScope();
  const { listed, refresh } = scope.run(() =>
    useFolders(
      () => open.value,
      () => treeOf([{ id: DISK, title: 'Disk', favorite: false, hideCompleted: false, ...page.value }]),
      ({ file }) => {
        const { promise, resolve } = Promise.withResolvers<Listed>();
        asked.push({
          file,
          async answer(answered) {
            resolve(answered);
            await promise;
          },
        });
        return promise;
      },
    ),
  )!;
  const shown = (folder: PageFile) => {
    const listing = listed(folder);
    return listing && ('problem' in listing ? listing.problem : listing.entries.map(({ name }) => name));
  };
  return { open, page, asked, shown, refresh, files: () => asked.map(({ file }) => file) };
}

it('reads a folder when it is opened, and lets go of what was in it when it is closed', async () => {
  const { asked, files, open, shown } = openWindow();
  await expect.poll(files).toEqual(['']);
  expect(shown(top), 'before it was read').toBeUndefined();
  await asked[0].answer(holds('a.md', 'sub'));
  expect(shown(top)).toEqual(['a.md', 'sub']);

  open.value = [top, sub];
  await expect.poll(files, { message: 'only the one that was opened' }).toEqual(['', 'sub']);
  await asked[1].answer({ ok: false, failure: { kind: 'no-access', message: 'The system doesn’t allow this' } });
  expect(shown(sub)).toBe('The system doesn’t allow this');

  open.value = [sub];
  await expect.poll(() => shown(top)).toBeUndefined();
});

it('reads it again when something in it was changed from here, when it is elsewhere, and when the window is back', async () => {
  const { asked, files, open, page, shown, refresh } = openWindow();
  open.value = [top, sub];
  await expect.poll(files).toEqual(['', 'sub']);
  page.value = { ...page.value, fileChanges: 1 };
  await expect.poll(files).toEqual(['', 'sub', '', 'sub']);
  page.value = { ...page.value, path: '/moved' };
  await expect.poll(() => files().length).toBe(6);
  window.dispatchEvent(new Event('focus'));
  expect(files()).toHaveLength(8);
  refresh(DISK);
  expect(files()).toHaveLength(10);
  refresh('Document-other' as PageId);
  expect(files()).toHaveLength(10);

  await asked[8].answer(holds('new.md'));
  await asked[0].answer(holds('old.md'));
  expect(shown(top), 'what an earlier one answers late is how it was').toEqual(['new.md']);
});

it('goes on showing what it held while the window is cut off', async () => {
  const { asked, files, shown, refresh } = openWindow();
  await expect.poll(files).toHaveLength(1);
  await asked[0].answer(holds('a.md'));
  refresh(DISK);
  await asked[1].answer({ ok: false, failure: { kind: 'disconnected', message: 'Cut off' } });
  expect(shown(top)).toEqual(['a.md']);
});
