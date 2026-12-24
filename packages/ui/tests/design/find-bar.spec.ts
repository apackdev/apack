// @vitest-environment jsdom
// Words looked for in what is shown, by the keys that go from one place to the next
import { afterEach, expect, it, vi } from 'vitest';
import { byRole, mountHeld, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import FindBar from '../../src/design/FindBar.vue';

afterEach(unmountAll);

async function open(given: { modelValue: string; [prop: string]: unknown }) {
  const onStep = vi.fn();
  const onClose = vi.fn();
  const { root, props } = await mountHeld(FindBar, { label: 'Find in text', ...given, onStep, onClose });
  const field = byRole('searchbox', 'Find in text') as HTMLInputElement;
  field.focus();
  const isDisabled = (name: string) => (byRole('button', name) as HTMLButtonElement).disabled;
  return { props, onStep, onClose, field, isDisabled, says: () => root.textContent!.trim() };
}

it('goes to the next place with Enter, and to the one before with Shift', async () => {
  const { onStep, says } = await open({ modelValue: 'cat', at: 2, of: 3 });
  expect(says()).toBe('2 of 3');
  await press('Enter');
  await press('Enter', { shiftKey: true });
  byRole('button', 'Next').click();
  byRole('button', 'Previous').click();
  expect(onStep.mock.calls.flat()).toEqual(['next', 'previous', 'next', 'previous']);
});

it('says so when the words are nowhere, and has nowhere to go', async () => {
  const { onStep, says, isDisabled } = await open({ modelValue: 'cat', at: 1, of: 0 });
  expect(says()).toBe('No results');
  expect([isDisabled('Next'), isDisabled('Previous')]).toEqual([true, true]);
  await press('Enter');
  expect(onStep).not.toHaveBeenCalled();
});

it('says nothing about places while no words are written, or until it is known', async () => {
  const { props, says } = await open({ modelValue: '', at: 1, of: 0 });
  expect(says()).toBe('');
  Object.assign(props, { modelValue: 'cat', of: undefined });
  await press('a');
  expect(says()).toBe('');
});

it('says when not everything was counted, and what is so where nothing was found in the part that was looked through', async () => {
  const { props, says } = await open({ modelValue: 'cat', at: 3, of: 200, more: true });
  expect(says()).toBe('3 of 200+');
  Object.assign(props, { of: 0, none: 'None in recent output' });
  await settle();
  expect(says()).toBe('None in recent output');
});

it('goes up with Enter where the newest is found first, and says of its arrows that they lead to older and newer', async () => {
  const { onStep } = await open({ modelValue: 'cat', at: 1, of: 3, newestFirst: true });
  await press('Enter');
  byRole('button', 'Older').click();
  byRole('button', 'Newer').click();
  expect(onStep.mock.calls.flat()).toEqual(['next', 'next', 'previous']);
  expect(byRole('button', 'Older').getAttribute('aria-keyshortcuts')).toBe('Enter');
  expect(byRole('button', 'Newer').getAttribute('aria-keyshortcuts')).toBe('Shift+Enter');
});

it('offers to match the case only where that can be asked for', async () => {
  const onCase = vi.fn();
  const { props } = await open({ modelValue: 'cat', 'onUpdate:matchCase': onCase });
  const offered = () => [...document.querySelectorAll('button')].some((button) => button.getAttribute('aria-label') === 'Match case');
  expect(offered()).toBe(false);
  Object.assign(props, { matchCase: false });
  await settle();
  expect(byRole('button', 'Match case').getAttribute('aria-pressed')).toBe('false');
  byRole('button', 'Match case').click();
  expect(onCase).toHaveBeenCalledWith(true);
});

it('closes with Escape at once, whatever is written in it and whichever part has the focus', async () => {
  const { onClose, field } = await open({ modelValue: 'cat', at: 1, of: 1 });
  await press('Escape');
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(field.value).toBe('cat');
  byRole('button', 'Next').focus();
  await press('Escape');
  expect(onClose).toHaveBeenCalledTimes(2);
});
