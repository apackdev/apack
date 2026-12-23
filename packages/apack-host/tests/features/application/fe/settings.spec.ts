// What the shell does with the settings its window follows: it tells each surface its feature's, and reads the app's
// hotkeys when a key is pressed.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { state } from '@apackdev/state';
import type { HotkeyEvent, Surface } from '@apackdev/sdk/fe';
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

it('does what the hotkey pressed is set to now, and nothing while hotkeys are being recorded', () => {
  const press: HotkeyEvent = {
    type: 'HOTKEY_PRESSED',
    key: 'F6',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    preventDefault() {},
  };
  const pressed = () => {
    app.send({ type: 'PROCESS_GLOBAL_HOTKEY', hotkeyEvent: press });
    return app.read()!.data.activeSurfaceId;
  };
  expect(pressed()).toBe('ext/notes');
  shell.settings.set({ app: { hotkeys: { switchSurfaceDown: { key: 'F6', modifiers: [] } } } });
  expect(pressed()).toBe('ext/board');
  app.send({ type: 'HOTKEYS_RECORDING_START' });
  expect(pressed()).toBe('ext/board');
});
