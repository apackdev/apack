// @vitest-environment jsdom
// The lists chosen from while something else keeps the focus: a screen reader is told where the highlight is
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import Autocomplete from '../../src/design/Autocomplete.vue';

afterEach(unmountAll);

/** What the combobox says is highlighted */
const highlighted = (combobox: HTMLElement) =>
  document.getElementById(combobox.getAttribute('aria-activedescendant')!)?.textContent?.trim();

it('says which suggestion Enter would take', async () => {
  const props = reactive({
    modelValue: 'ti',
    suggestions: ['title', 'timestamp'],
    placeholder: 'Field name',
    'onUpdate:modelValue': vi.fn(),
  });
  await mount(Autocomplete, props);
  const input = byRole('combobox', 'Field name');
  input.focus();
  await nextTick();

  await press('ArrowDown');
  await press('ArrowDown');
  expect(highlighted(input)).toBe('timestamp');
  await press('Enter');
  expect(props['onUpdate:modelValue']).toHaveBeenCalledExactlyOnceWith('timestamp');
});
