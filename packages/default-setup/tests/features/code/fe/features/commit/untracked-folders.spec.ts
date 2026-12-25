// An untracked folder is one row of the panel. Opened, it lists the files in it, and the list is kept current:
// with the status that follows a change, and when the folder itself is said to have changed.
import { expect, it } from 'vitest';
import type { GitStatusFile } from '@apackdev/git';
import { changeOf, startCommit, statusOf, type CommitHarness } from './_support/commit.ts';

const folder = (path: string): GitStatusFile => ({ path, status: 'untracked', staged: false, isDirectory: true });
const listings = (h: CommitHarness) => h.asksOf('readUntracked').map(({ event }) => event.path);

async function panelShowing(...files: GitStatusFile[]) {
  const h = startCommit();
  h.send({ type: 'commit.SHOWN' });
  await h.refresh().answer(statusOf({ files }));
  h.reset();
  return h;
}

const listed = (h: CommitHarness, files: string[], truncated = false) => h.latestAsk('readUntracked').answer({ files, truncated });

it("opens a folder's row by asking what is in it, lists that, and closes it again", async () => {
  const h = await panelShowing(folder('third-party/'));

  h.send({ type: 'commit.TOGGLE_FOLDER', path: 'third-party/' });
  expect(listings(h)).toEqual(['third-party/']);
  await listed(h, ['third-party/a.js', 'third-party/lib/b.js'], true);
  expect(h.open().data.openFolders).toEqual({ 'third-party/': { files: ['third-party/a.js', 'third-party/lib/b.js'], truncated: true } });

  h.send({ type: 'commit.TOGGLE_FOLDER', path: 'third-party/' });
  expect(h.open().data.openFolders).toEqual({});
});

it('drops a listing that arrives for a folder closed since it was asked for', async () => {
  const h = await panelShowing(folder('third-party/'));
  h.send({ type: 'commit.TOGGLE_FOLDER', path: 'third-party/' });
  h.send({ type: 'commit.TOGGLE_FOLDER', path: 'third-party/' });

  await listed(h, ['third-party/a.js']);

  expect(h.open().data.openFolders).toEqual({});
});

it('closes a folder whose row is gone from the status, and lists again the ones still there', async () => {
  const h = await panelShowing(folder('third-party/'), folder('scratch/'));
  h.send({ type: 'commit.TOGGLE_FOLDER', path: 'third-party/' });
  h.send({ type: 'commit.TOGGLE_FOLDER', path: 'scratch/' });
  await listed(h, ['scratch/a.js']);
  h.reset();

  await h.refresh().answer(statusOf({ files: [folder('third-party/')] }));

  expect(Object.keys(h.open().data.openFolders)).toEqual(['third-party/']);
  expect(listings(h)).toEqual(['third-party/']);
});

it('lists an open folder again when told it changed, and not when told of another file', async () => {
  const h = await panelShowing(folder('third-party/'));
  h.send({ type: 'commit.TOGGLE_FOLDER', path: 'third-party/' });
  h.reset();

  h.send({ type: 'repository.CHANGED', changed: changeOf({ diffs: true, files: ['src/a.ts'] }) });
  expect(listings(h)).toEqual([]);

  h.send({ type: 'repository.CHANGED', changed: changeOf({ diffs: true, files: ['third-party/'] }) });
  expect(listings(h)).toEqual(['third-party/']);
});
