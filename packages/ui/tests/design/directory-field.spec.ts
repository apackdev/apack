// @vitest-environment jsdom
// A folder picked from those of the user's projects, or from the disk
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  byRole,
  fakeSettings,
  mountHeld,
  press,
  settle,
  startFeTestRuntime,
  stopFeTestRuntime,
  unmountAll,
} from '@apackdev/sdk/testing/fe';
import DirectoryField from '../../src/design/DirectoryField.vue';

const selectDirectory = vi.fn<() => Promise<string | null>>();
beforeEach(() => {
  const projects = [
    { name: 'apack', color: '#3B82F6', directories: ['/work/apack', '/work/state'] },
    { name: 'Empty', color: '#3B82F6', directories: [] },
  ];
  startFeTestRuntime({ settings: fakeSettings({ app: { projects } }) });
  vi.stubGlobal('electronAPI', { fileUtils: { selectDirectory } });
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
  selectDirectory.mockReset();
});

async function openList(given: { modelValue: string | null; noneLabel?: string }) {
  const held = await mountHeld(DirectoryField, { label: 'Folder', ...given });
  byRole('combobox', 'Folder').focus();
  await press('Enter');
  await settle();
  return held;
}
const options = () => Array.from(document.querySelectorAll('[role="option"]'), ({ textContent }) => textContent!.trim());

it('offers the folders of the projects, each with its path', async () => {
  const { changes } = await openList({ modelValue: '/work/apack' });
  expect(options()).toEqual(['apack/work/apack', 'state/work/state']);
  expect(document.body.textContent).not.toContain('Empty');

  await press('ArrowDown');
  await settle();
  await press('Enter');
  expect(changes).toEqual([['modelValue', '/work/state']]);
});

it('offers the one it has when that is in no project, and none by the name it is given', async () => {
  const { changes } = await openList({ modelValue: '/elsewhere/site', noneLabel: 'The last one opened' });
  expect(options()).toEqual(['The last one opened', 'site/elsewhere/site', 'apack/work/apack', 'state/work/state']);

  await press('ArrowUp');
  await settle();
  await press('Enter');
  expect(changes).toEqual([['modelValue', null]]);
});

it('takes one from the disk, and stays as it is when none was chosen there', async () => {
  const { changes } = await mountHeld(DirectoryField, { label: 'Folder', modelValue: null });
  selectDirectory.mockResolvedValueOnce(null).mockResolvedValueOnce('/new/one');
  byRole('button', 'Choose another folder…').click();
  await settle();
  expect(changes).toEqual([]);

  byRole('button', 'Choose another folder…').click();
  await settle();
  expect(changes).toEqual([['modelValue', '/new/one']]);
  expect(byRole('combobox', 'Folder').textContent).toContain('one');
});
