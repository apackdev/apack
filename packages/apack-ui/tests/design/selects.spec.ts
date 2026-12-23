// @vitest-environment jsdom
// The lists chosen from while something else keeps the focus: a screen reader is told where the highlight is
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import Autocomplete from '../../src/design/Autocomplete.vue';
import DirectorySelect from '../../src/design/DirectorySelect.vue';

afterEach(unmountAll);

/** What the combobox says is highlighted */
const highlighted = (combobox: HTMLElement) =>
  document.getElementById(combobox.getAttribute('aria-activedescendant')!)?.textContent?.trim();

function directories(modelValue: string | null) {
  const props = reactive({
    modelValue,
    projects: [{ name: 'apack', color: '#fff', directories: ['/work/first', '/work/second'] }],
    'onUpdate:modelValue': vi.fn((value: string | null) => {
      props.modelValue = value;
    }),
  });
  return props;
}

it.each(['Enter', ' ', 'ArrowDown'])('opens on %j and picks the directory the arrows reach', async (key) => {
  const props = directories(null);
  await mount(DirectorySelect, props);
  const select = byRole('combobox', 'Directory');
  select.focus();

  await press(key);
  expect(select.getAttribute('aria-expanded')).toBe('true');
  expect(highlighted(select)).toBe('Use last opened directory');
  await press('ArrowDown');
  await press('ArrowDown');
  expect(highlighted(select)).toContain('second');
  await press('Enter');

  expect(props['onUpdate:modelValue']).toHaveBeenCalledExactlyOnceWith('/work/second');
  expect(select.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(select);
});

it('leaves the directory as it was on Escape', async () => {
  const props = directories('/work/first');
  await mount(DirectorySelect, props);
  const select = byRole('combobox', 'Directory');
  select.focus();

  await press('Enter');
  await press('ArrowDown');
  await press('Escape');

  expect(props['onUpdate:modelValue']).not.toHaveBeenCalled();
  expect(select.getAttribute('aria-expanded')).toBe('false');
});

it('shows where each directory is, a long path without its middle', async () => {
  const short = '/Users/someone/work/web';
  const long = '/Users/someone/Develop/Projects/client/monorepo/packages/web';
  await mount(DirectorySelect, { ...directories(null), projects: [{ name: 'apack', color: '#fff', directories: [short, long] }] });
  byRole('combobox', 'Directory').focus();
  await press('Enter');

  const shown = [...document.querySelectorAll('[role="option"]')].map((option) => option.textContent);
  expect(shown[1]).toContain(short);
  expect(shown[2]).toContain('/Users/someone/Develop/Projects/…/packages/web');
});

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
