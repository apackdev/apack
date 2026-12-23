// @vitest-environment jsdom
// Recording a shortcut from the keyboard, where every key is both a way to use the page and a shortcut to record
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing/fe';
import KeyboardShortcutInput from '../../src/components/KeyboardShortcutInput.vue';
import { byRole, mount, press, unmountAll } from '../_support/mount.ts';

let sent: string[];
beforeEach(() => {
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
  vi.useRealTimers();
});

async function recorder() {
  const changed = vi.fn();
  await mount(KeyboardShortcutInput, { label: 'Previous Surface', modelValue: { modifiers: ['cmd'], key: 'j' }, onChange: changed });
  return changed;
}

it('keeps its shortcut when Tab passes through it', async () => {
  const changed = await recorder();
  byRole('button', 'Previous Surface: Command + J').focus();

  // The browser is left to move the focus on
  expect(await press('Tab')).toBe(true);
  expect(changed).not.toHaveBeenCalled();
});

it('records the key pressed after Enter', async () => {
  const changed = await recorder();
  byRole('button', 'Previous Surface: Command + J').focus();

  await press('Enter');
  expect(byRole('button', 'Previous Surface: Press keys...')).toBeTruthy();
  // Enter, held down, repeats
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true }));
  expect(changed).not.toHaveBeenCalled();

  await press('k');
  expect(changed).toHaveBeenCalledExactlyOnceWith({ modifiers: [], key: 'k' });
});

it('keeps the global hotkeys off when another shortcut is picked to record while one is', async () => {
  const input = (label: string) => mount(KeyboardShortcutInput, { label, modelValue: { modifiers: ['cmd'], key: 'j' } });
  await input('Previous');
  await input('Next');
  const [previous, next] = ['Previous', 'Next'].map((name) => byRole('button', `${name}: Command + J`));
  vi.useFakeTimers();
  previous!.focus();
  previous!.click();
  next!.focus();
  next!.click();

  vi.runAllTimers();
  expect(sent).toEqual(['HOTKEYS_RECORDING_START', 'HOTKEYS_RECORDING_START']);

  next!.blur();
  vi.runAllTimers();
  expect(sent.at(-1)).toBe('HOTKEYS_RECORDING_END');
});
