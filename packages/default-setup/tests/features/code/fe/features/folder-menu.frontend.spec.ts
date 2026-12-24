// The menu of the open folder's name, over each of Code's panels: the ways to another folder, what can be done with this
// one, and the projects it is a part of.
import { expect, it } from 'vitest';
import type { AppProject } from '@apackdev/sdk';
import { byRole, press, settle } from '@apackdev/sdk/testing/fe';
import { choose, offered, openMenu } from '../../../../_support/pointer.ts';
import { openExplorer } from './explorer/_support/explorer.ts';

const HARBOR: AppProject = { name: 'Harbor', directories: ['/work', '/deep/in/harbor-docs'], color: '#2563eb' };
const PILOT: AppProject = { name: 'Pilot', directories: ['/other/pilot'], color: '#16a34a' };

const folderMenu = () => byRole('button', 'Folder: work');
const chosenFolders = (h: Awaited<ReturnType<typeof openExplorer>>) =>
  h.tells.flatMap(({ event }) => (event.type === 'SET_BASE_DIRECTORY' ? [event.path] : []));

it('opens the folder of a project, or one that is chosen on disk', async () => {
  const h = await openExplorer({ files: [], projects: [HARBOR, PILOT] });
  const own = await openMenu(folderMenu());
  expect(own.slice(0, 2)).toEqual(['Open project', 'Open folder…']);
  await press('Escape');
  await settle();

  await choose(folderMenu(), 'Open project');
  expect(offered().filter((label) => !own.includes(label))).toEqual(['work', 'in/harbor-docs', 'other/pilot']);
  await press('Escape');
  await settle();
  await choose(folderMenu(), 'Open project', 'other/pilot');
  expect(chosenFolders(h)).toEqual(['/other/pilot']);

  await choose(byRole('button', 'Folder: pilot'), 'Open folder…');
  expect(chosenFolders(h), 'none was chosen').toHaveLength(1);
  h.system.fileUtils.selectDirectory.mockResolvedValueOnce('/work');
  await choose(byRole('button', 'Folder: pilot'), 'Open folder…');
  expect(chosenFolders(h)).toEqual(['/other/pilot', '/work']);
});

it('says where the folder is and reads it again, from a right click too', async () => {
  const h = await openExplorer({ files: [] });
  expect(folderMenu().title).toBe('/work');
  folderMenu().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await settle();
  const withIt = ['Open terminal here', 'Copy path', 'Show in folder', 'Refresh'];
  expect(offered()).toEqual(['Open folder…', ...withIt, 'New project from folder', 'Manage projects…']);
  await press('Escape');
  await settle();

  await choose(folderMenu(), 'Open terminal here');
  expect(h.latestAsk('CREATE').event).toMatchObject({ cwd: '/work' });
  await choose(folderMenu(), 'Copy path');
  expect(h.system.clipboard.writeText.mock.calls).toEqual([['/work']]);
  await choose(folderMenu(), 'Show in folder');
  expect(h.system.shell.showItemInFolder.mock.calls).toEqual([['/work']]);
  expect(h.reading()).toEqual([]);
  await choose(folderMenu(), 'Refresh');
  expect(h.reading()).toEqual(['/work']);
});

it('makes the folder a project or a part of one, but not twice, and says when that could not be saved', async () => {
  const h = await openExplorer({ files: [], projects: [HARBOR, PILOT] });
  const saved = () => h.settings.updates.map(({ path, value }) => [path, value]);

  await choose(folderMenu(), 'Add to project');
  const inOne = [...document.querySelectorAll('[role="menuitemcheckbox"]')].map((item) => [
    item.textContent!.trim(),
    item.getAttribute('aria-checked'),
    item.getAttribute('aria-disabled') === 'true',
  ]);
  expect(inOne).toEqual([
    ['Harbor', 'true', true],
    ['Pilot', 'false', false],
  ]);
  await press('Escape');
  await settle();

  await choose(folderMenu(), 'Add to project', 'Pilot');
  const joined = { ...PILOT, directories: ['/other/pilot', '/work'] };
  expect(saved()).toEqual([[['projects'], [HARBOR, joined]]]);

  await choose(folderMenu(), 'New project from folder');
  const made = h.settings.updates.at(-1)!.value as AppProject[];
  expect(made.slice(0, 2)).toEqual([HARBOR, joined]);
  expect(made[2]).toMatchObject({ name: 'work', directories: ['/work'] });
  expect(made[2]!.color, 'a color of its own').not.toBe(made[0]!.color);

  h.settings.answer({ status: 'refused', problems: ['The disk is full'] });
  await choose(folderMenu(), 'New project from folder');
  await expect
    .poll(() => h.prompts.notices)
    .toMatchObject([{ kind: 'error', title: "Couldn't save the projects", text: 'The disk is full' }]);
});
