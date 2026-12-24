// A file that is staged or unstaged moves in the commit panel on the click, before git has answered. What the
// panel then shows is a guess that git's answer replaces, so two things must not undo it meanwhile: a status that
// was read before the write landed, and the answer to a status asked before the latest one.
import { expect, it } from 'vitest';
import type { GitStatusFile } from '@apackdev/git';
import { changeOf, startCommit, statusOf } from './_support/commit.ts';

const edited: GitStatusFile = { path: 'a.ts', status: 'modified', staged: false };
const staged: GitStatusFile = { path: 'a.ts', status: 'modified', staged: true };

async function panelShowing(...files: GitStatusFile[]) {
  const h = startCommit();
  await h.refresh().answer(statusOf({ files }));
  const listed = () => h.open().data.files;
  expect(listed()).toEqual(files);
  return { h, listed, statusRead: (...now: GitStatusFile[]) => h.latestAsk('readStatus').answer(statusOf({ files: now })) };
}

it('moves a staged file at once, holds a status read before the write landed, and then shows what git says', async () => {
  const { h, listed, statusRead } = await panelShowing(edited);

  h.send({ type: 'commit.STAGE_FILES', paths: ['a.ts'] });
  expect(listed(), 'before git has answered').toEqual([staged]);

  // Another window's news has the panel ask again, and the answer is of the repository before the write
  h.send({ type: 'commit.SHOWN' });
  h.send({ type: 'repository.CHANGED', changed: changeOf({ status: true }) });
  await statusRead(edited);
  expect(listed(), 'the file is not put back').toEqual([staged]);

  const statusAsks = h.asksOf('readStatus').length;
  await h.latestAsk('stage').answer(undefined);
  expect(h.asksOf('readStatus'), 'git is asked once the write is answered').toHaveLength(statusAsks + 1);

  const fromGit: GitStatusFile[] = [staged, { path: 'b.ts', status: 'untracked', staged: false }];
  await statusRead(...fromGit);
  expect(listed()).toEqual(fromGit);
});

it('moves an unstaged file at once', async () => {
  const { h, listed } = await panelShowing(staged);

  h.send({ type: 'commit.UNSTAGE_FILES', paths: ['a.ts'] });

  expect(listed()).toEqual([{ ...edited, originalPath: undefined }]);
});

it('puts a file back, and says why, when staging it is refused', async () => {
  const { h, listed, statusRead } = await panelShowing(edited);
  h.send({ type: 'commit.STAGE_FILES', paths: ['a.ts'] });

  await h.latestAsk('stage').refuse('the index is locked', { kind: 'git' });
  expect(h.open().data.failure?.message).toBe('the index is locked');
  await statusRead(edited);

  expect(listed()).toEqual([edited]);
  expect(h.open().data.failure?.message, 'which a status that is read says nothing about').toBe('the index is locked');
});

it('asks git for the list once, after the last of several writes is answered', async () => {
  const { h } = await panelShowing(edited);
  h.send({ type: 'commit.STAGE_FILES', paths: ['a.ts'] });
  h.send({ type: 'commit.UNSTAGE_FILES', paths: ['a.ts'] });
  const statusAsks = h.asksOf('readStatus').length;

  await h.latestAsk('stage').answer(undefined);
  expect(h.asksOf('readStatus'), 'one write is still unanswered').toHaveLength(statusAsks);

  await h.latestAsk('unstage').answer(undefined);
  expect(h.asksOf('readStatus')).toHaveLength(statusAsks + 1);
});

it('shows the answer to the latest status it asked for, and stops waiting on an earlier one', async () => {
  const { h, listed } = await panelShowing(edited);
  const earlier = h.refresh();
  const latest = h.refresh();

  expect(earlier.stopped).toBe(true);
  await earlier.answer(statusOf());
  expect(listed(), 'the earlier answer is not shown').toEqual([edited]);

  await latest.answer(statusOf({ files: [staged] }));
  expect(listed()).toEqual([staged]);
});
