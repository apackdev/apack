// @vitest-environment jsdom
// Recording a shortcut from the keyboard, where every key is both a way to use the page and a shortcut to record
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import type { KeyboardShortcut } from '@apackdev/sdk/fe';
import { byRole, mountHeld, press, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import ShortcutField from '../../src/design/ShortcutField.vue';

let sent: string[];
beforeEach(() => {
  vi.stubGlobal('navigator', { platform: 'MacIntel', userAgent: navigator.userAgent });
  sent = [];
  const shell = { at: 'running', data: { surfaceIds: [], activeSurfaceId: '', surfaceVisibility: {}, commands: [], panelSizes: {} } };
  startFeTestRuntime({
    stateSystem: {
      read: () => shell,
      subscribe: () => () => {},
      send: (_to: unknown, event: { type: string }) => {
        sent.push(event.type);
      },
    } as never,
  });
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const draw = (label = 'Previous', modelValue: KeyboardShortcut | null = { modifiers: ['cmd'], key: 'j' }) =>
  mountHeld(ShortcutField, { label, modelValue });

/** The control, whatever it shows by now */
const field = (label = 'Previous') => document.querySelector<HTMLButtonElement>(`button[aria-label^="${label}:"]`)!;

it('shows one that is written as a text as it shows any other', async () => {
  await mountHeld(ShortcutField, { label: 'Previous', modelValue: 'cmd+shift+j' });
  expect(byRole('button', 'Previous: ⇧⌘J')).toBeDefined();
});

it('keeps its shortcut when Tab passes through it', async () => {
  const { changes } = await draw();
  byRole('button', 'Previous: ⌘J').focus();

  // The browser is left to move the focus on
  expect(await press('Tab')).toBe(true);
  expect(changes).toEqual([]);
});

it('records the key pressed after Enter', async () => {
  const { changes } = await draw();
  field().focus();

  await press('Enter');
  expect(byRole('button', 'Previous: Press the keys…')).toBe(document.activeElement);
  // Enter, held down, repeats
  await press('Enter', { repeat: true });
  await press('Shift', { shiftKey: true });
  expect(changes).toEqual([]);

  await press('K', { metaKey: true, shiftKey: true });
  expect(changes).toEqual([['modelValue', { modifiers: ['cmd', 'shift'], key: 'K' }]]);
  expect(byRole('button', 'Previous: ⇧⌘K')).toBe(document.activeElement);
});

it('takes two arrows held together as one shortcut', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const { changes } = await draw();
  field().focus();
  field().click();
  await press('ArrowUp', { altKey: true });
  await press('ArrowLeft', { altKey: true });
  expect(changes).toEqual([]);
  vi.runAllTimers();
  expect(changes).toEqual([['modelValue', { modifiers: ['option'], key: 'ArrowLeft+ArrowUp' }]]);
});

it('keeps one that works everywhere so when it is recorded again', async () => {
  const { changes } = await draw('Previous', { modifiers: ['cmd'], key: 'j', global: true });
  field().focus();
  field().click();
  await press('k', { metaKey: true });
  expect(changes).toEqual([['modelValue', { modifiers: ['cmd'], key: 'k', global: true }]]);
});

it('is cleared by the button beside it, and goes on from the field', async () => {
  const { changes } = await draw();
  byRole('button', 'Clear Previous').click();
  await nextTick();
  expect(changes).toEqual([['modelValue', null]]);
  expect(byRole('button', 'Previous: Not set')).toBe(document.activeElement);
  expect(document.querySelectorAll('button')).toHaveLength(1);
});

describe('the shortcuts of the window', () => {
  const RECORDING = 'HOTKEYS_RECORDING_START';
  const RECORDED = 'HOTKEYS_RECORDING_END';

  it('stay off while one is recorded, and until its keys are let go', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await draw();
    field().focus();
    field().click();
    expect(sent).toEqual([RECORDING]);
    await press('k', { metaKey: true });
    expect(sent).toEqual([RECORDING]);
    vi.runAllTimers();
    expect(sent).toEqual([RECORDING, RECORDED]);
  });

  it('stay off when another is picked to record while one is', async () => {
    await draw('Previous');
    await draw('Next');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    field('Previous').focus();
    field('Previous').click();
    field('Next').focus();
    field('Next').click();
    vi.runAllTimers();
    expect(sent).toEqual([RECORDING, RECORDING]);

    field('Next').blur();
    vi.runAllTimers();
    expect(sent.at(-1)).toBe(RECORDED);
  });

  it('come back when the field goes away while it records', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await draw();
    field().click();
    unmountAll();
    vi.runAllTimers();
    expect(sent).toEqual([RECORDING, RECORDED]);
  });
});
