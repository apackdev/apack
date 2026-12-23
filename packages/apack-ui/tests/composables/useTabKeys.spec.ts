// @vitest-environment jsdom
// The tabs of a bar from the keyboard: moved with Alt and an arrow as dragging moves them, closed as the middle button does
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h, nextTick, ref, shallowRef } from 'vue';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import { useTabKeys } from '../../src/composables/useTabKeys.ts';
import type { DraggableTab } from '../../src/composables/useTabDragDrop.ts';

const said = () => document.querySelector('[role="status"]')?.textContent?.trim();
const focused = () => document.activeElement?.textContent;
const tabs = shallowRef<DraggableTab[]>([]);
const shown = () => tabs.value.map((tab) => tab.id).join('');

beforeEach(async () => {
  // What a browser has and jsdom does not
  vi.stubGlobal('CSS', { escape: (text: string) => text });
  tabs.value = [{ id: 'a' }, { id: 'g', groupId: 'group' }, { id: 'b' }, { id: 'p', pinned: true }, { id: 'c' }];
  await mount({
    setup() {
      const bar = ref<HTMLElement | null>(null);
      const { onTabKey } = useTabKeys({
        tabs,
        tabGroups: ref([{ id: 'group' }]),
        bar,
        nameOf: (id) => `Tab ${id}`,
        onReorder: (from, to) => {
          const tab = tabs.value[from];
          tabs.value = tabs.value.toSpliced(from, 1).toSpliced(to, 0, tab);
        },
        onClose: (id) => {
          if (id === 'p') return false;
          tabs.value = tabs.value.filter((tab) => tab.id !== id);
        },
      });
      return () =>
        h(
          'div',
          { ref: bar },
          tabs.value.map(({ id }) =>
            h('div', { key: id, 'data-tab-id': id, onKeydown: (event: KeyboardEvent) => onTabKey(event, id) }, [
              h('button', { 'data-tab-name': '' }, id),
            ]),
          ),
        );
    },
  });
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});

it('moves a tab past the next one of its own row, over tabs shown elsewhere', async () => {
  byRole('button', 'a').focus();
  await press('ArrowRight', { altKey: true });
  expect(shown()).toBe('gbapc');
  expect(said()).toBe('Tab a, 2 of 3');

  byRole('button', 'c').focus();
  await press('ArrowLeft', { altKey: true });
  expect(shown()).toBe('gbcap');
  expect(focused()).toBe('c');
});

it('keeps a tab in its group', async () => {
  byRole('button', 'g').focus();
  await press('ArrowRight', { altKey: true });
  expect(shown()).toBe('agbpc');
  expect(said()).toBe('Tab g, 1 of 1');
});

it('closes a tab and goes on to the one beside it', async () => {
  byRole('button', 'b').focus();
  await press('Delete');
  await nextTick();
  expect(shown()).toBe('agpc');
  expect(focused()).toBe('p');

  byRole('button', 'c').focus();
  await press('Backspace');
  await nextTick();
  expect(focused()).toBe('p');

  await press('Delete');
  expect(shown()).toBe('agp');
});

it('closes one tab for a key held down', async () => {
  byRole('button', 'b').focus();
  await press('Backspace');
  await nextTick();
  expect(focused()).toBe('p');
  byRole('button', 'c').focus();

  expect(await press('Backspace', { repeat: true }), 'nothing else acts on it').toBe(false);
  await nextTick();
  expect(shown()).toBe('agpc');
  expect(focused()).toBe('c');
});
