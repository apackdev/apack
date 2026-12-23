// @vitest-environment jsdom
// What a screen reader calls the parts that show no words
import { afterEach, expect, it, vi } from 'vitest';
import { h } from 'vue';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import ColorPicker from '../../src/design/ColorPicker.vue';
import NameSaveHeader from '../../src/design/NameSaveHeader.vue';

afterEach(unmountAll);

it('names a colour, and says which one is chosen', async () => {
  const chosen = vi.fn();
  await mount(ColorPicker, { modelValue: '#EF4444', onChange: chosen });
  document.querySelector<HTMLElement>('button')!.focus();
  await press('Enter');

  expect(byRole('button', 'Red').getAttribute('aria-pressed')).toBe('true');
  byRole('button', 'Blue').focus();
  await press('Enter');
  expect(chosen).toHaveBeenCalledExactlyOnceWith('#3B82F6');
});

it('labels the input its slot is filled with', async () => {
  await mount(NameSaveHeader, { label: 'Name' }, { default: ({ inputId }: { inputId: string }) => h('input', { id: inputId }) });
  expect(document.querySelector('input')!.labels![0].textContent!.trim()).toBe('Name');
});
