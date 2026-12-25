// What a person is asked before files are deleted: how many go, which, and what goes with them
import { afterEach, beforeEach, expect, it } from 'vitest';
import { fakePrompts, startFeTestRuntime, stopFeTestRuntime, type FakePrompts } from '@apackdev/sdk/testing';
import type { FileInfo } from '#features/code/be/types.ts';
import { confirmDelete } from '#features/code/fe/features/explorer/deleting.ts';

let prompts: FakePrompts;
beforeEach(() => {
  prompts = fakePrompts({ confirm: true });
  startFeTestRuntime({ prompts });
});
afterEach(stopFeTestRuntime);

const file = (name: string, type: FileInfo['type'] = 'file'): FileInfo => ({ name, path: `/work/${name}`, type });

it('names five of many, and says that what is in a folder goes with it', async () => {
  expect(await confirmDelete([file('src', 'directory'), ...['a', 'b', 'c', 'd', 'e'].map((name) => file(name))], [])).toBe(true);
  expect(prompts.confirmations).toEqual([
    {
      title: 'Delete 6 items?',
      text: "“src”, “a”, “b”, “c”, “d”, and 1 more will be permanently deleted, with everything in them. This can't be undone.",
      action: 'Delete',
      danger: true,
    },
  ]);
});

it('names no more of the files with unsaved changes either', async () => {
  await confirmDelete([file('src', 'directory')], ['src/a', 'src/b', 'src/c', 'src/d', 'src/e', 'src/f', 'src/g']);
  expect(prompts.confirmations[0]!.text).toContain(
    '7 files are open with unsaved changes, which will be lost too: src/a, src/b, src/c, src/d, src/e, and 2 more.',
  );
});
