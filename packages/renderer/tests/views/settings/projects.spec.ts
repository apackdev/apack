// The projects a person keeps: each change is saved as it is made, over what is stored by then
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppProject } from '@apackdev/sdk/types';
import { byRole, fakePrompts, fakeSettings, mount, press, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';

let settings: ReturnType<typeof fakeSettings>;
vi.mock('@/runtime/settings', () => ({ settingsPort: new Proxy({}, { get: (_target, member) => Reflect.get(settings, member) }) }));

import Projects from '@/views/settings/pages/Projects.vue';

const project = (name: string, ...directories: string[]): AppProject => ({ name, directories, color: '#3b82f6' });

const originalElectron = Object.getOwnPropertyDescriptor(window, 'electronAPI');
let agrees: boolean;
let prompts: ReturnType<typeof fakePrompts>;
let stopHost: () => void;
/** The directory the system's dialog answers */
let directory: string | null;

beforeEach(() => {
  agrees = true;
  prompts = fakePrompts({ confirm: () => agrees });
  settings = fakeSettings({ app: { projects: [] } });
  stopHost = startFeTestRuntime({ settings, prompts });
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: { fileUtils: { selectDirectory: async () => directory } },
  });
});
afterEach(() => {
  unmountAll();
  stopHost();
  vi.useRealTimers();
  if (originalElectron) Object.defineProperty(window, 'electronAPI', originalElectron);
  else Reflect.deleteProperty(window, 'electronAPI');
});

const show = async (...projects: AppProject[]) => {
  settings.set({ app: { projects } });
  await mount(Projects, { title: 'Projects' });
};
const click = async (name: string) => {
  byRole('button', name).click();
  await settle();
};
const fields = () => [...document.querySelectorAll<HTMLInputElement>('input[placeholder="Project name"]')];
const names = () => fields().map(({ value }) => value);
async function rename(index: number, name: string) {
  const field = fields()[index];
  field.value = name;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await Promise.resolve();
}
/** What was saved, each time as the names and the directories of the list */
const saved = () =>
  settings.updates.map(({ target, path, value }) => {
    expect([target, path]).toEqual([{ kind: 'app' }, ['projects']]);
    return (value as AppProject[]).map((each) => [each.name, ...each.directories]);
  });

it('adds a project named after its directory, in front of the others and in a color of its own', async () => {
  await show(project('Site', '/work/site'));
  directory = '/work/new-app';
  await click('Add project…');
  expect(saved()).toEqual([
    [
      ['new-app', '/work/new-app'],
      ['Site', '/work/site'],
    ],
  ]);
  const [added, site] = settings.updates[0].value as AppProject[];
  expect(added.color).not.toBe(site.color);
});

it('saves a name with the next change to the list, and once', async () => {
  await show(project('Site', '/work/site'));
  await rename(0, 'Website');
  expect(settings.updates).toEqual([]);
  directory = '/work/assets';
  await click('Add directory…');
  unmountAll();
  expect(saved()).toEqual([[['Website', '/work/site', '/work/assets']]]);
});

it('saves the name typed last when the page closes', async () => {
  await show(project('Site', '/work/site'));
  await rename(0, 'Website');
  unmountAll();
  expect(saved()).toEqual([[['Website', '/work/site']]]);
});

it('keeps what it is given as it was, and shows a project with no directory', async () => {
  const stored = project('Site');
  await show(stored);
  expect(names()).toEqual(['Site']);
  await rename(0, 'Website');
  unmountAll();
  expect(stored).toEqual(project('Site'));
});

it.each(['Add project…', 'Add directory…'])('takes no directory twice: %s', async (button) => {
  await show(project('Site', '/work/site', '/work/assets'));
  directory = '/work/assets';
  await click(button);
  expect(prompts.notices).toMatchObject([{ kind: 'warning', title: 'This directory is already in Site' }]);
  expect(settings.updates).toEqual([]);
});

it('takes a directory away, and never the only one', async () => {
  await show(project('Site', '/work/site', '/work/assets'));
  await click('Remove work/site');
  expect(saved()).toEqual([[['Site', '/work/assets']]]);
  expect((byRole('button', 'A project keeps one directory') as HTMLButtonElement).disabled).toBe(true);
});

it.each([true, false])('removes a project once the person agrees (%s), though the list was changed meanwhile', async (agreed) => {
  await show(project('Site', '/work/site'), project('App', '/work/app'));
  agrees = agreed;
  const { confirm } = prompts;
  prompts.confirm = (confirmation) => {
    settings.set({ app: { projects: [project('New', '/work/new'), project('Site', '/work/site'), project('App', '/work/app')] } });
    return confirm(confirmation);
  };
  await click('Remove App');
  expect(prompts.confirmations).toMatchObject([{ title: 'Remove “App”?', danger: true }]);
  expect(saved()).toEqual(
    agreed
      ? [
          [
            ['New', '/work/new'],
            ['Site', '/work/site'],
          ],
        ]
      : [],
  );
});

it('shows the list another window saved while a name was being typed', async () => {
  await show(project('Site', '/work/site'));
  await rename(0, 'Website');
  settings.set({ app: { projects: [project('Other', '/work/other')] } });
  await settle();
  expect(names()).toEqual(['Other']);
  unmountAll();
  expect(settings.updates).toEqual([]);
});

it('moves a project with Alt and an arrow, saves it once, and keeps the focus on it', async () => {
  await show(project('One', '/1'), project('Two', '/2'), project('Three', '/3'));
  byRole('button', 'Move One').focus();
  await press('ArrowDown', { altKey: true });
  await settle();
  expect(names()).toEqual(['Two', 'One', 'Three']);
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Move One');
  expect(settings.updates).toHaveLength(1);
});

it('says why a change was not saved, and shows what is', async () => {
  settings.answer({ status: 'refused', problems: ['Not now'] });
  await show(project('Site', '/work/site', '/work/assets'));
  await click('Remove work/assets');
  expect(byRole('status', 'Not now')).toBeDefined();
  expect(byRole('button', 'Remove work/assets')).toBeDefined();
});
