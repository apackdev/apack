// The window's commands: which keys each has once the person changed some, which one a key press runs, and which are in each
// other's way.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PaletteEntry } from '@apackdev/sdk/define';
import type { Shortcut } from '@apackdev/sdk/utils/pure';
import {
  applying,
  commandPressed,
  commandsOf,
  conflictsOf,
  isInitialShortcut,
  type ShortcutChanges,
  type WindowCommand,
} from '../../../../../src/features/application/fe/palette/commands.ts';

beforeEach(() => void vi.stubGlobal('navigator', { platform: 'MacIntel' }));
afterEach(() => void vi.unstubAllGlobals());

const entry = (id: string, shortcut?: Shortcut, more: Partial<PaletteEntry> = {}): PaletteEntry => ({
  id,
  title: id,
  event: { type: id },
  ...(shortcut && { shortcut }),
  ...more,
});

const SURFACES = [
  { ref: 'host/application', label: 'App', palette: [entry('palette', 'cmd+k', { everywhere: true })] },
  { ref: 'core/code', label: 'Code', palette: [entry('save', 'cmd+s'), entry('terminal', 'ctrl+`'), entry('format')] },
  { ref: 'core/scripts', label: 'Scripts', palette: [entry('save', 'cmd+s')] },
  { ref: 'core/threads', label: 'Threads', palette: [entry('list', 'cmd+e', { everywhere: true })] },
  { ref: 'core/logs', label: 'Logs' },
];
const all = (changes: ShortcutChanges = {}) => commandsOf(SURFACES, changes);
const of = (commands: readonly WindowCommand[], key: string) => commands.find((command) => command.key === key)!;

it('names each by its surface and its own id', () => {
  expect(all().map(({ key, label }) => `${label}: ${key}`)).toEqual([
    'App: host/application/palette',
    'Code: core/code/save',
    'Code: core/code/terminal',
    'Code: core/code/format',
    'Scripts: core/scripts/save',
    'Threads: core/threads/list',
  ]);
});

it('has the keys the person gave it, and keeps those it started with', () => {
  const commands = all({ 'core/code/save': 'Shift+Cmd+S', 'core/code/terminal': null, 'core/code/format': 'cmd+shift+f' });
  expect(of(commands, 'core/code/save')).toMatchObject({ shortcut: 'cmd+shift+s', initial: 'cmd+s' });
  expect(of(commands, 'core/code/terminal').shortcut).toBeUndefined();
  expect(of(commands, 'core/code/terminal').initial).toBe('ctrl+`');
  expect(of(commands, 'core/code/format')).toMatchObject({ shortcut: 'cmd+shift+f' });
  expect(of(commands, 'core/scripts/save').shortcut).toBe('cmd+s');
});

it('keeps its own keys where what is stored is no shortcut', () => {
  expect(of(all({ 'core/code/save': 'cmd+shfit+s' }), 'core/code/save').shortcut).toBe('cmd+s');
});

it('knows the keys a command starts with, or that it starts with none, whatever it has now', () => {
  const commands = all({ 'core/code/save': 'cmd+shift+s', 'core/code/format': 'cmd+j' });
  const isInitial = (key: string, shortcut: Shortcut | null) => isInitialShortcut(of(commands, key), shortcut);
  expect([isInitial('core/code/save', 'cmd+s'), isInitial('core/code/save', 'cmd+shift+s')]).toEqual([true, false]);
  expect(isInitial('core/code/save', null), 'to have none is a change').toBe(false);
  expect([isInitial('core/code/format', null), isInitial('core/code/format', 'cmd+j')]).toEqual([true, false]);
});

it('passes over keys that were given to a command there no longer is', () => {
  expect(all({ 'core/code/renamed': 'cmd+s', 'gone/board/new': null })).toEqual(all());
});

it('takes Ctrl for the accelerator off a Mac, where both are one key', () => {
  const changes = { 'core/code/format': 'cmd+`' };
  const terminal = (commands: readonly WindowCommand[]) => of(commands, 'core/code/terminal');
  expect(commandPressed(all(changes), 'cmd+`', { open: 'core/code' })?.key).toBe('core/code/format');
  expect(conflictsOf(all(changes), terminal(all(changes)))).toEqual([]);
  expect(isInitialShortcut(terminal(all()), 'cmd+`')).toBe(false);

  vi.stubGlobal('navigator', { platform: 'Linux x86_64' });
  expect(commandPressed(all(), 'cmd+`', { open: 'core/code' })?.key).toBe('core/code/terminal');
  expect(conflictsOf(all(changes), terminal(all(changes))).map(({ key }) => key)).toEqual(['core/code/format']);
  expect(isInitialShortcut(terminal(all()), 'cmd+`')).toBe(true);
});

it('applies while its surface holds something in the field it asks after, or in the one inside that', () => {
  const palette = [entry('save', undefined, { when: 'file' }), entry('close', undefined, { when: 'tabs.active' }), entry('open')];
  const commands = commandsOf([{ ref: 'core/code', label: 'Code', palette }], {});
  const applies = (data?: Readonly<Record<string, unknown>>) => applying(commands, () => data).map(({ id }) => id);
  expect(applies({ file: 'a.ts', tabs: { active: 'tab-1' } })).toEqual(['save', 'close', 'open']);
  expect(applies({ file: '', tabs: { active: undefined } })).toEqual(['open']);
  expect(applies({ file: [], tabs: null })).toEqual(['open']);
  expect(applies()).toEqual(['open']);
});

it("runs the surface's own command that has the focus, then the open one's, then one that works everywhere", () => {
  const commands = all({ 'core/scripts/save': 'cmd+e' });
  const run = (pressed: Shortcut, open: string, focused?: string) => commandPressed(commands, pressed, { open, focused })?.key;
  expect(run('cmd+s', 'core/code')).toBe('core/code/save');
  expect(run('cmd+s', 'core/logs')).toBeUndefined();
  expect(run('cmd+e', 'core/logs')).toBe('core/threads/list');
  expect(run('cmd+e', 'core/scripts')).toBe('core/scripts/save');
  // The chat stands beside every surface, and is Threads'
  expect(run('cmd+e', 'core/scripts', 'core/threads')).toBe('core/threads/list');
  expect(run('cmd+s', 'core/code', 'core/threads')).toBe('core/code/save');
});

it('finds what else has the same keys in the same place', () => {
  const conflicts = (changes: ShortcutChanges, key: string) => {
    const commands = all(changes);
    return conflictsOf(commands, of(commands, key)).map((other) => other.key);
  };
  expect(conflicts({}, 'core/code/save')).toEqual([]);
  expect(conflicts({ 'core/code/format': 'cmd+s' }, 'core/code/save')).toEqual(['core/code/format']);
  expect(conflicts({ 'core/threads/list': 'cmd+k' }, 'host/application/palette')).toEqual(['core/threads/list']);
  // Code's own is meant there, and the other one everywhere else
  expect(conflicts({ 'core/code/format': 'cmd+k' }, 'core/code/format')).toEqual([]);
  expect(conflicts({}, 'core/code/format')).toEqual([]);
});
