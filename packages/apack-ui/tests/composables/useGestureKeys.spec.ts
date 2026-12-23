// @vitest-environment jsdom
// What a mouse does with its right button and with a modifier held, from the keyboard
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, h, nextTick, reactive, type EffectScope } from 'vue';
import { ContextMenuContent, ContextMenuItem, ContextMenuPortal, ContextMenuRoot, ContextMenuTrigger } from 'reka-ui';
import { Copy } from 'lucide-vue-next';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import ContextMenuPopup from '../../src/design/ContextMenuPopup.vue';
import { useContextMenu } from '../../src/composables/useContextMenu.ts';
import { useGestureKeys } from '../../src/composables/useGestureKeys.ts';

let scope: EffectScope;
const platform = (name: string) => vi.stubGlobal('navigator', { platform: name, userAgent: navigator.userAgent });

beforeEach(() => {
  platform('MacIntel');
  // reka-ui measures the menu it places, which jsdom has nothing to do with
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  scope = effectScope();
  scope.run(useGestureKeys);
});
afterEach(() => {
  scope.stop();
  unmountAll();
  vi.unstubAllGlobals();
});

/** What has the focus, by what it says: two elements that differ are compared by printing the whole page */
const focused = () => document.activeElement?.textContent?.trim();

/** A row whose name can be focused, inside the trigger of a reka-ui menu */
const row = (onSelect: (item: string) => void) => () =>
  h(ContextMenuRoot, null, () => [
    h(ContextMenuTrigger, { asChild: true }, () => h('div', [h('button', 'Row')])),
    h(ContextMenuPortal, () =>
      h(ContextMenuContent, () =>
        ['Open', 'Rename'].map((item) => h(ContextMenuItem, { key: item, onSelect: () => onSelect(item) }, () => item)),
      ),
    ),
  ]);

it.each([
  ['F10', { shiftKey: true }],
  ['ContextMenu', {}],
] as const)('opens the menu of the focused row on %s, on its first item, and gives the focus back', async (key, modifiers) => {
  const selected = vi.fn();
  await mount({ render: row(selected) });
  byRole('button', 'Row').focus();

  await press(key, modifiers);
  await vi.waitFor(() => expect(focused()).toBe('Open'));
  await press('ArrowDown');
  expect(focused()).toBe('Rename');
  await press('Enter');

  await vi.waitFor(() => expect(focused()).toBe('Row'));
  expect(selected).toHaveBeenCalledExactlyOnceWith('Rename');
});

it('closes the menu on Escape, and the focus is back on the row', async () => {
  await mount({ render: row(() => {}) });
  byRole('button', 'Row').focus();
  await press('F10', { shiftKey: true });
  await vi.waitFor(() => expect(focused()).toBe('Open'));

  await press('Escape');
  await vi.waitFor(() => expect(focused()).toBe('Row'));
  expect(document.querySelector('[role="menu"]')).toBeNull();
});

it('focuses the first item though the component that first used a menu is gone', async () => {
  const props = reactive({ first: true });
  const Row = { render: row(() => {}) };
  await mount({ render: () => [props.first ? h(ContextMenuRoot, { key: 'first' }) : null, h(Row, { key: 'row' })] });
  props.first = false;
  await nextTick();
  byRole('button', 'Row').focus();

  await press('F10', { shiftKey: true });
  await vi.waitFor(() => expect(focused()).toBe('Open'));
});

it('asks once for a menu, and clicks once, however long the key is held', async () => {
  const [asked, clicked] = [vi.fn(), vi.fn()];
  const button = document.body.appendChild(document.createElement('button'));
  button.addEventListener('contextmenu', asked);
  button.addEventListener('click', clicked);
  button.focus();
  for (const repeat of [false, true, true]) {
    expect(await press('F10', { shiftKey: true, repeat })).toBe(false);
    expect(await press('Enter', { metaKey: true, repeat })).toBe(false);
  }
  expect([asked, clicked].map((each) => each.mock.calls.length)).toEqual([1, 1]);
});

it('leaves the first item alone when the mouse opened the menu', async () => {
  await mount({ render: row(() => {}) });
  const button = byRole('button', 'Row');
  button.focus();
  await press('Shift');
  button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
  button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

  await vi.waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('menu'));
});

it('opens a menu drawn by hand on its first item, and gives the focus back', async () => {
  const copied = vi.fn();
  await mount({
    setup() {
      const { showMenu, menuPos, open } = useContextMenu();
      return () =>
        h('div', { onContextmenu: (event: MouseEvent) => open(event, 1) }, [
          h('button', 'Row'),
          h(ContextMenuPopup, {
            show: showMenu.value,
            pos: menuPos.value,
            items: [{ label: 'Copy', icon: Copy, class: '', action: copied }],
            onClose: () => {
              showMenu.value = false;
            },
          }),
        ]);
    },
  });
  byRole('button', 'Row').focus();

  await press('F10', { shiftKey: true });
  expect(focused()).toBe('Copy');
  await press('Enter');
  expect(copied).toHaveBeenCalledOnce();
  expect(focused()).toBe('Row');
});

it('asks at the item a list says its keys are on, on every platform', async () => {
  platform('Win32');
  const list = document.body.appendChild(document.createElement('div'));
  list.tabIndex = 0;
  list.innerHTML = '<div id="a">a</div><div id="b">b</div>';
  list.setAttribute('aria-activedescendant', 'b');
  const asked = vi.fn();
  list.addEventListener('contextmenu', (event) => asked((event.target as Element).id));
  list.focus();

  await press('ContextMenu');
  expect(asked).toHaveBeenCalledExactlyOnceWith('b');
});

it('keeps the key from what is focused, and leaves the asking to a browser that does it', async () => {
  platform('Win32');
  const editor = document.body.appendChild(document.createElement('textarea'));
  const heard = vi.fn();
  editor.addEventListener('keydown', heard);
  editor.addEventListener('contextmenu', heard);
  editor.focus();

  // Not taken, so the browser goes on to ask for the menu
  expect(await press('F10', { shiftKey: true })).toBe(true);
  expect(heard).not.toHaveBeenCalled();
});

it('clicks the focused button with Cmd or Ctrl held, unless something had a use for the key', async () => {
  const clicked = vi.fn((event: MouseEvent) => [event.metaKey, event.ctrlKey, event.shiftKey]);
  const button = document.body.appendChild(document.createElement('button'));
  button.addEventListener('click', clicked);
  button.focus();

  await press('Enter', { metaKey: true });
  await press('Enter', { ctrlKey: true, shiftKey: true });
  expect(clicked.mock.results.map(({ value }) => value)).toEqual([
    [true, false, false],
    [false, true, true],
  ]);

  button.addEventListener('keydown', (event) => event.preventDefault());
  await press('Enter', { metaKey: true });
  expect(clicked).toHaveBeenCalledTimes(2);
});
