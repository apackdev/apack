// @vitest-environment jsdom
// Words looked for in what is shown, by the keys that go from one place to the next
import { afterEach, expect, it, vi } from 'vitest';
import { byRole, mountHeld, press, unmountAll } from '@apackdev/sdk/testing/fe';
import FindBar from '../../src/design/FindBar.vue';

afterEach(unmountAll);

async function open(given: { modelValue: string; at?: number; of?: number }) {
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

it('closes with Escape at once, whatever is written in it and whichever part has the focus', async () => {
  const { onClose, field } = await open({ modelValue: 'cat', at: 1, of: 1 });
  await press('Escape');
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(field.value).toBe('cat');
  byRole('button', 'Next').focus();
  await press('Escape');
  expect(onClose).toHaveBeenCalledTimes(2);
});
