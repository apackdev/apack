// What the shell does with the settings its window follows: it tells each surface its feature's, and gives each command the
// keys the person chose.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { state } from '@apackdev/state';
import type { Surface } from '@apackdev/sdk/fe';
import { createShell, type ShellRuntime } from '../../../../src/fe/index.ts';
import { fakeShell, surface } from './fakes.ts';

let app: ShellRuntime;
let shell: ReturnType<typeof fakeShell>;
let heard: Array<{ surface: string; settings: unknown }>;

/** A surface that records the settings it is told */
const listening = (id: string): Surface => ({
  ...surface(id),
  state: state<{}, { type: 'FEATURE_SETTINGS_UPDATED'; settings: unknown }>()({
    on: { FEATURE_SETTINGS_UPDATED: ({ settings }) => void heard.push({ surface: id, settings }) },
  }),
});

beforeEach(() => {
  heard = [];
  shell = fakeShell({ surfaces: [listening('ext/notes'), listening('ext/board')] });
  app = createShell(shell.options).start();
});
afterEach(() => app.stop());

it('tells a surface the settings of its own feature when they change', () => {
  shell.changeFeature('ext/board', { columns: 3 });
  expect(heard).toEqual([{ surface: 'ext/board', settings: { columns: 3 } }]);
});

it('tells nobody the settings of a feature whose surface does not run, nor any once it stopped', () => {
  shell.changeFeature('ext/system-only', { depth: 2 });
  app.stop();
  shell.changeFeature('ext/board', { columns: 3 });
  expect(heard).toEqual([]);
});

it('gives a command the keys the person chose for it, from the start and as they choose', () => {
  const add = { id: 'add', title: 'Add a card', shortcut: 'cmd+n', event: { type: 'ADD' } } as const;
  const keysOf = (name: string) => app.read()!.data.windowCommands.find(({ key }) => key === name)?.shortcut;
  shell.offer({ ref: 'ext/board', palette: [add] });
  expect([keysOf('ext/board/add'), keysOf('host/application/side-panel')]).toEqual(['cmd+n', 'cmd+b']);

  shell.settings.set({ app: { shortcuts: { 'ext/board/add': 'cmd+shift+n', 'host/application/side-panel': null } } });
  expect([keysOf('ext/board/add'), keysOf('host/application/side-panel')]).toEqual(['cmd+shift+n', undefined]);
  // A pack that comes later finds what was chosen for it
  shell.offer({ ref: 'ext/board', palette: [] });
  shell.offer({ ref: 'ext/board', palette: [add] });
  expect(keysOf('ext/board/add')).toBe('cmd+shift+n');

  app.stop();
  app = createShell(shell.options).start();
  expect(keysOf('ext/board/add')).toBe('cmd+shift+n');
  shell.settings.set({ app: { shortcuts: {} } });
  expect([keysOf('ext/board/add'), keysOf('host/application/side-panel')]).toEqual(['cmd+n', 'cmd+b']);
});
