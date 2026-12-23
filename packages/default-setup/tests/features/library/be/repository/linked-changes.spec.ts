// The files of a linked folder are the user's own on disk: what they do to one here is noted, for a turn of an agent
// running beside them in that folder
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { userChangesSince } from '#features/code/be/services/user-changes.ts';
import { createFile, deleteItems, moveItems, readFile, renameItem, writeFile } from '#features/library/be/repository/symlink.ts';

let directory: string | undefined;
afterEach(() => {
  if (directory) fs.rmSync(directory, { recursive: true, force: true });
});

it('notes each file the user changes, wherever it was and is, and none they only read', async () => {
  const folder = (directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'linked-changes-'))));
  const at = (...parts: string[]) => path.join(folder, ...parts);
  fs.mkdirSync(at('into'));
  for (const file of ['written', 'renamed', 'moved', 'deleted', 'read']) fs.writeFileSync(at(file), file);

  await readFile(at('read'));
  await createFile(folder, 'made', '');
  await writeFile(at('written'), 'mine');
  await renameItem(at('renamed'), 'named');
  await moveItems([at('moved')], at('into'));
  await deleteItems([at('deleted')]);

  expect(
    userChangesSince(0)
      .map((file) => path.relative(folder, file))
      .sort(),
  ).toEqual(['deleted', 'into/moved', 'made', 'moved', 'named', 'renamed', 'written']);
});
