// @vitest-environment jsdom
// A menu drawn by hand, from the keyboard: the arrows walk it, Enter runs what is focused, Escape closes it alone
import { afterEach, expect, it, vi } from 'vitest';
import { h, nextTick, reactive } from 'vue';
import { Copy } from 'lucide-vue-next';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import ContextMenuPopup from '../../src/design/ContextMenuPopup.vue';
import CategoryFilter from '../../src/design/CategoryFilter.vue';
import EmojiPicker from '../../src/design/EmojiPicker.vue';

afterEach(unmountAll);

async function openMenu() {
  const opener = document.body.appendChild(document.createElement('button'));
  opener.focus();
  const rename = vi.fn();
  const props = reactive({
    show: false,
    pos: { x: 0, y: 0 },
    items: [
      { label: 'Copy', icon: Copy, class: '', action: vi.fn() },
      { label: 'Rename', icon: Copy, class: '', action: rename },
    ],
    onClose: () => {
      props.show = false;
    },
  });
  await mount(ContextMenuPopup, props);
  props.show = true;
  await nextTick();
  return { opener, rename, props };
}

it('runs the item the arrows reached and gives the focus back', async () => {
  const { opener, rename, props } = await openMenu();

  await press('ArrowDown');
  expect(document.activeElement).toBe(byRole('menuitem', 'Copy'));
  await press('ArrowDown');
  await press('Enter');

  expect(rename).toHaveBeenCalledOnce();
  expect(props.show).toBe(false);
  expect(document.activeElement).toBe(opener);
});

it('goes round from the first item to the last', async () => {
  await openMenu();
  await press('ArrowDown');
  await press('ArrowUp');
  expect(document.activeElement).toBe(byRole('menuitem', 'Rename'));
});

it('closes on Escape without the key reaching what is behind it', async () => {
  const { props } = await openMenu();
  const behind = vi.fn();
  document.addEventListener('keydown', behind);

  await press('Escape');
  expect(props.show).toBe(false);
  expect(behind).not.toHaveBeenCalled();

  // Closed, it leaves the key to whoever is there
  await press('Escape');
  expect(behind).toHaveBeenCalledOnce();
  document.removeEventListener('keydown', behind);
});

it('closes the popup opened last, and leaves the one under it open', async () => {
  const under = await openMenu();
  const over = await openMenu();

  await press('Escape');
  expect([under.props.show, over.props.show]).toEqual([true, false]);
  await press('Escape');
  expect(under.props.show).toBe(false);
});

it('says which categories are shown, and toggles one from the keyboard', async () => {
  const toggled = vi.fn();
  await mount(CategoryFilter, {
    categories: [
      { name: 'Git', color: '#fff' },
      { name: 'Notes', color: '#000' },
    ],
    selectedCategories: ['Git'],
    onToggleCategory: toggled,
  });
  byRole('button', 'Category1').focus();
  await press('Enter');

  expect(byRole('button', 'Git').getAttribute('aria-pressed')).toBe('true');
  byRole('button', 'Notes').focus();
  await press('Enter');
  expect(toggled).toHaveBeenCalledExactlyOnceWith('Notes');
});

it('gives the focus back when it closes, though it stays on the page while it is animated away', async () => {
  await mount(CategoryFilter, { categories: [{ name: 'Git', color: '#fff' }], selectedCategories: [], onToggleCategory: vi.fn() });
  byRole('button', 'Category').focus();
  await press('Enter');
  expect(document.activeElement).toBe(byRole('button', 'All'));
  await press('Escape');
  expect(document.activeElement).toBe(byRole('button', 'Category'));

  // It scrolls its icons back to the top, which jsdom has nothing to do with
  Element.prototype.scrollTo ??= () => {};
  await mount(EmojiPicker, {}, { default: (({ toggle }: { toggle: () => void }) => h('button', { onClick: toggle }, 'Icon')) as never });
  byRole('button', 'Icon').focus();
  await press('Enter');
  await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Search icons'));
  await press('Escape');
  expect(document.activeElement).toBe(byRole('button', 'Icon'));
});
