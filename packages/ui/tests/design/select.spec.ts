// @vitest-environment jsdom
// Choosing from a list, with and without a search over it
import { isAnyMenuOpen } from '@apackdev/sdk/fe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, nextTick, type Component } from 'vue';
import { byRole, mount, mountHeld, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import Picker from '../../src/design/Picker.vue';
import Select from '../../src/design/Select.vue';
import TagField from '../../src/design/TagField.vue';

afterEach(unmountAll);

const options = [
  { value: null, label: 'Last opened' },
  { heading: 'Projects' },
  { value: 'a', label: 'Alpha', description: 'The first one' },
  { value: 'b', label: 'Beta', disabled: true },
  { value: 'g', label: 'Gamma' },
];

const shown = () =>
  [...document.querySelectorAll('[role="option"]')].map((option) => option.firstElementChild?.firstElementChild?.textContent?.trim());
const highlighted = () => document.querySelector('[role="option"][data-highlighted]')?.textContent?.trim();

async function openSelect(given: Record<string, unknown> = {}) {
  const held = await mountHeld(Select, { modelValue: 'a' as string | null, options, label: 'Project', ...given });
  const select = byRole('combobox', 'Project');
  select.focus();
  await press('ArrowDown');
  await settle();
  return { ...held, select };
}

describe.each([{ searchable: false }, { searchable: true }])('a select, searchable: $searchable', ({ searchable }) => {
  it('opens on an arrow, on what is chosen, and says that a menu is open', async () => {
    const { select } = await openSelect({ searchable });
    expect(select.getAttribute('aria-expanded')).toBe('true');
    expect(shown()).toEqual(['Last opened', 'Alpha', 'Beta', 'Gamma']);
    expect(highlighted()).toContain('Alpha');
    expect(isAnyMenuOpen.value).toBe(true);
    unmountAll();
    expect(isAnyMenuOpen.value).toBe(false);
  });

  it('chooses with the keys, past what is disabled, and gives the focus back', async () => {
    const { select, changes } = await openSelect({ searchable });
    await press('ArrowDown');
    await settle();
    expect(highlighted()).toContain('Gamma');
    await press('Enter');
    await settle();
    expect(changes).toEqual([['modelValue', 'g']]);
    expect(select.textContent).toContain('Gamma');
    expect(select.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(select);
  });

  it('leaves what is chosen on Escape', async () => {
    const { select, changes } = await openSelect({ searchable });
    await press('ArrowDown');
    await press('Escape');
    await settle();
    expect(changes).toEqual([]);
    expect(select.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(select);
  });

  it('tells a value that is null from none', async () => {
    const { props, select } = await openSelect({ searchable, modelValue: undefined, placeholder: 'Pick one' });
    expect(select.textContent).toContain('Pick one');
    props.modelValue = null;
    await nextTick();
    expect(select.textContent).toContain('Last opened');
  });
});

/** Types in the search that a list opened with, which has the focus */
async function search(text: string) {
  const input = document.activeElement as HTMLInputElement;
  expect(input.getAttribute('aria-label')).toMatch(/^Search /);
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

describe('the search over a select', () => {
  const headings = () => document.body.textContent!.includes('Projects');

  it('finds by a label and by its description, and chooses the first found', async () => {
    const { changes } = await openSelect({ searchable: true, modelValue: 'g' });
    await search('first');
    expect(shown()).toEqual(['Alpha']);
    expect(headings()).toBe(true);
    await press('Enter');
    expect(changes).toEqual([['modelValue', 'a']]);
  });

  it('leaves out a heading with nothing under it, and says when nothing matches', async () => {
    await openSelect({ searchable: true });
    await search('last');
    expect(shown()).toEqual(['Last opened']);
    expect(headings()).toBe(false);
    await search('zzz');
    expect(shown()).toEqual([]);
    expect(document.body.textContent).toContain('Nothing matches “zzz”');
  });

  it('closes when what is chosen is chosen again, without a change', async () => {
    const { select, changes } = await openSelect({ searchable: true });
    await press('Enter');
    await settle();
    expect(changes).toEqual([]);
    expect(select.getAttribute('aria-expanded')).toBe('false');
  });

  it('offers its own words last, where they can be an option', async () => {
    const other = (words: string) => (words.includes('.') ? { value: words, label: `Use ${words}` } : undefined);
    const { changes } = await openSelect({ searchable: true, other });
    await search('alp');
    expect(shown()).toEqual(['Alpha']);
    await search('  my.own ');
    expect(shown()).toEqual(['Use my.own']);
    await press('Enter');
    expect(changes).toEqual([['modelValue', 'my.own']]);
  });
});

describe('a list to pick from', () => {
  async function openPicker(given: Record<string, unknown> = {}) {
    /** What was picked, and what had the focus as it was said */
    const picked: [value: unknown, focused: string | null | undefined][] = [];
    const onPick = (value: unknown) => picked.push([value, document.activeElement?.textContent]);
    // Its slot is required, which no component of any type can be said to need
    await mount(Picker as Component, { label: 'Add to it', options, onPick, ...given }, { default: () => h('button', 'Add') });
    byRole('button', 'Add').focus();
    await press('Enter');
    await settle();
    return picked;
  }

  it('is searched and picked from with the keys, and gives the focus back before it says what', async () => {
    const picked = await openPicker();
    expect(isAnyMenuOpen.value).toBe(true);
    await search('gam');
    await press('Enter');
    await settle();
    expect(picked).toEqual([['g', 'Add']]);
    expect(isAnyMenuOpen.value).toBe(false);
  });

  it('says the same thing again when it is picked again, and nothing on Escape', async () => {
    const picked = await openPicker({ other: (words: string) => ({ value: words, label: words }) });
    for (const words of ['mine', 'mine']) {
      await search(words);
      await press('Enter');
      await settle();
      await press('Enter');
      await settle();
    }
    await press('Escape');
    await settle();
    expect(picked).toEqual([
      ['mine', 'Add'],
      ['mine', 'Add'],
    ]);
  });
});

describe('a field of tags', () => {
  const tags = [{ name: 'idea', color: '#EF4444' }, { name: 'later' }, { name: 'work' }];

  async function openTags(given: Record<string, unknown> = {}) {
    const held = await mountHeld(TagField, { modelValue: ['later'] as string[], options: tags, label: 'Tags', ...given });
    const input = document.querySelector<HTMLInputElement>('[role="combobox"]')!;
    input.focus();
    return { ...held, input };
  }
  async function write(input: HTMLInputElement, text: string) {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
  }
  const offered = () => [...document.querySelectorAll('[role="option"]')].map((option) => option.textContent!.trim());

  it('adds the tag that was found, and is ready for the next', async () => {
    const { input, changes } = await openTags();
    await write(input, 'wo');
    expect(offered()).toEqual(['work']);
    await press('Enter');
    await settle();
    expect(changes).toEqual([['modelValue', ['later', 'work']]]);
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
  });

  it('takes one away in the list, where it is checked, with Backspace, and with its button', async () => {
    const { input, changes, props } = await openTags({ modelValue: ['later', 'idea'] });
    await write(input, 'later');
    await press('Enter');
    await settle();
    expect(props.modelValue).toEqual(['idea']);

    await press('Backspace');
    expect(props.modelValue).toEqual([]);

    props.modelValue = ['work'];
    await nextTick();
    byRole('button', 'Remove work').click();
    expect(changes.at(-1)).toEqual(['modelValue', []]);
  });

  it('leaves the tags alone while Backspace has text to take', async () => {
    const { input, changes } = await openTags();
    await write(input, 'x');
    await press('Backspace');
    expect(changes).toEqual([]);
  });

  it('adds a new name only where it may, and never one that is there already', async () => {
    const { input, props } = await openTags();
    await write(input, 'garden');
    expect(offered()).toEqual([]);

    props.allowNew = true;
    await settle();
    expect(offered()).toEqual(['Add “garden”']);
    await write(input, 'WORK');
    expect(offered()).toEqual(['work']);
    await write(input, 'garden');
    await press('Enter');
    await settle();
    expect(props.modelValue).toEqual(['later', 'garden']);
    // It is no option, and can still be taken away in the list
    await write(input, 'garden');
    expect(offered()).toEqual(['garden']);
  });

  it('says which are chosen to whoever hears it, and sends no form on Enter', async () => {
    const sent = vi.fn((event: Event) => event.preventDefault());
    const { input, root } = await openTags();
    const form = document.body.appendChild(document.createElement('form'));
    form.addEventListener('submit', sent);
    form.append(root);
    input.focus();
    const described = input
      .getAttribute('aria-describedby')!
      .split(' ')
      .map((id) => document.getElementById(id)!.textContent);
    expect(described).toContain('Selected: later');

    await write(input, 'zzz');
    expect(await press('Enter')).toBe(false);
    expect(sent).not.toHaveBeenCalled();
  });
});
