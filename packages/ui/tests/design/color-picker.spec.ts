// @vitest-environment jsdom
// Picking a color by its name
import { afterEach, expect, it } from 'vitest';
import { byRole, mountHeld, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import ColorPicker from '../../src/design/ColorPicker.vue';

afterEach(unmountAll);

/** Opens it from the keyboard */
async function open(given: { modelValue: string | null; allowClear?: boolean; colors?: string[] }) {
  const held = await mountHeld(ColorPicker, { label: 'Color of Urgent', ...given });
  document.querySelector<HTMLElement>('button')!.focus();
  await press('Enter');
  await settle();
  return held;
}

it('says which color it has, and takes another', async () => {
  const { changes } = await open({ modelValue: '#ef4444' });
  const button = byRole('button', 'Color of Urgent: Red');
  expect(byRole('button', 'Red').getAttribute('aria-pressed')).toBe('true');

  byRole('button', 'Blue').focus();
  await press('Enter');
  await settle();
  expect(changes).toEqual([['modelValue', '#3B82F6']]);
  expect(document.activeElement).toBe(button);
  expect(button.getAttribute('aria-label')).toBe('Color of Urgent: Blue');
});

it('offers the color it has where it is none of the offered', async () => {
  await open({ modelValue: '#123456', colors: ['#EF4444'] });
  expect(byRole('button', '#123456').getAttribute('aria-pressed')).toBe('true');
});

it('offers to have none only where it may', async () => {
  const { changes } = await open({ modelValue: '#EF4444', allowClear: true });
  byRole('button', 'No color').click();
  await settle();
  expect(changes).toEqual([['modelValue', null]]);
  expect(byRole('button', 'Color of Urgent: none')).toBe(document.activeElement);

  unmountAll();
  await open({ modelValue: '#EF4444' });
  expect(() => byRole('button', 'No color')).toThrow();
});
