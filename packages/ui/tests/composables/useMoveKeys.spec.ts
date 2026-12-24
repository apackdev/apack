// @vitest-environment jsdom
// Moving an item of a list with Alt and an arrow: it goes where a drag would put it, keeps the focus and says its place
import { afterEach, beforeEach, expect, it } from 'vitest';
import { h, nextTick, ref } from 'vue';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import { placeIn, useMoveKeys } from '../../src/composables/useMoveKeys.ts';

const said = () => document.querySelector('[role="status"]')?.textContent?.trim();
const focused = () => document.activeElement?.textContent;

const order = ref<string[]>([]);
/** What a move asks for, which a backend answers later */
let asked: string[][] = [];

beforeEach(async () => {
  order.value = ['One', 'Two', 'Three'];
  asked = [];
  await mount({
    setup() {
      const step = (id: string, by: number) => {
        const to = order.value.indexOf(id) + by;
        if (to < 0 || to >= order.value.length) return false;
        asked.push(order.value.filter((item) => item !== id).toSpliced(to, 0, id));
        return true;
      };
      const { onMoveKey, shortcuts } = useMoveKeys<string>({
        moves: { ArrowUp: (id) => step(id, -1), ArrowDown: (id) => step(id, 1) },
        placeOf: (id) => placeIn(order.value, id),
        nameOf: (id) => id,
      });
      return () =>
        h(
          'ul',
          order.value.map((id) =>
            h('li', { key: id, onKeydown: (event: KeyboardEvent) => onMoveKey(event, id) }, [
              h('button', { 'aria-keyshortcuts': shortcuts }, id),
              h('input', { 'aria-label': `Name of ${id}` }),
            ]),
          ),
        );
    },
  });
});
afterEach(unmountAll);

const answer = async () => {
  order.value = asked.at(-1)!;
  await nextTick();
};

it('moves the item, keeps it focused, and says its place once it is there', async () => {
  byRole('button', 'Three').focus();
  await press('ArrowUp', { altKey: true });
  expect(said()).toBe('');

  await answer();
  expect([...document.querySelectorAll('li')].map((item) => item.textContent)).toEqual(['One', 'Three', 'Two']);
  expect(focused()).toBe('Three');
  expect(said()).toBe('Three, 2 of 3');

  await press('ArrowDown', { altKey: true });
  await answer();
  expect(focused()).toBe('Three');
  expect(said()).toBe('Three, 3 of 3');
});

it('says where the item is when it can go no further', async () => {
  byRole('button', 'Three').focus();
  await press('ArrowDown', { altKey: true });
  expect(asked).toEqual([]);
  expect(said()).toBe('Three, 3 of 3');
});

it('leaves an arrow alone in a field, without Alt, and with another key held', async () => {
  const field = document.querySelector<HTMLElement>('[aria-label="Name of One"]')!;
  field.focus();
  expect(await press('ArrowDown', { altKey: true })).toBe(true);
  byRole('button', 'One').focus();
  expect(await press('ArrowDown')).toBe(true);
  expect(await press('ArrowDown', { altKey: true, metaKey: true })).toBe(true);
  expect(asked).toEqual([]);
});

it('does not take the focus back from where the user went meanwhile', async () => {
  byRole('button', 'One').focus();
  await press('ArrowDown', { altKey: true });
  byRole('button', 'Three').focus();
  await answer();
  expect(focused()).toBe('Three');
});

it('forgets a move the user has left, by the keyboard or the mouse, whatever moves the item later', async () => {
  const leave = [
    () => byRole('button', 'Two').focus(),
    () => {
      document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      (document.activeElement as HTMLElement).blur();
    },
  ];
  for (const go of leave) {
    order.value = ['One', 'Two', 'Three'];
    await nextTick();
    byRole('button', 'One').focus();
    await press('ArrowDown', { altKey: true });
    go();
    (document.activeElement as HTMLElement).blur();
    await answer();
    expect(document.activeElement).toBe(document.body);
    expect(said()).toBe('');
  }
});

it('goes on with the next item when the one being moved leaves the list', async () => {
  byRole('button', 'Three').focus();
  await press('ArrowUp', { altKey: true });
  order.value = ['One', 'Two'];
  await nextTick();
  // Back again, and nobody's move
  order.value = ['Three', 'One', 'Two'];
  await nextTick();
  expect(document.activeElement).toBe(document.body);
  expect(said()).toBe('');
});

it('focuses an item drawn in another list, while the one it left is still leaving the page', async () => {
  const column = ref('Left');
  await mount({
    setup() {
      const { onMoveKey } = useMoveKeys<string>({
        moves: {
          ArrowRight: () => {
            column.value = 'Right';
          },
        },
        placeOf: () => column.value,
        nameOf: (id) => id,
        controlOf: () => document.querySelector<HTMLElement>(`[data-column="${column.value}"]`),
      });
      const card = (name: string) =>
        h('button', { key: name, 'data-column': name, onKeydown: (event: KeyboardEvent) => onMoveKey(event, 'Card') }, `Card in ${name}`);
      return () => h('div', column.value === 'Left' ? [card('Left')] : [card('Left'), card('Right')]);
    },
  });
  byRole('button', 'Card in Left').focus();
  await press('ArrowRight', { altKey: true });
  expect(focused()).toBe('Card in Right');
  expect(said()).toBe('Card, Right');
});
