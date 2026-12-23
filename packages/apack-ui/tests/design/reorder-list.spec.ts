// @vitest-environment jsdom
// Rows put in another order, by dragging one by its handle or from the keyboard
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import ReorderHandle from '../../src/design/ReorderHandle.vue';
import ReorderList from '../../src/design/ReorderList.vue';

const ROW_HEIGHT = 20;
const reorder = vi.fn();

const rows = () => Array.from(document.querySelectorAll('li'));
const drawn = () => rows().map(({ textContent }) => textContent);

// jsdom lays nothing out, so each row is said to be under the one before it
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { left: 0, top: rows().indexOf(this as HTMLLIElement) * ROW_HEIGHT, height: ROW_HEIGHT } as DOMRect;
  });
});
afterEach(() => {
  unmountAll();
  vi.restoreAllMocks();
  reorder.mockReset();
});

const draw = (names = ['a', 'b', 'c']) =>
  mount(
    ReorderList,
    { items: names.map((name) => ({ name })), nameOf: ({ name }: { name: string }) => name, onReorder: reorder },
    { default: ({ item, handle }: { item: { name: string }; handle: object }) => [h(ReorderHandle, handle as never), item.name] },
  );

/** What the browser tells an element about a drag, `clientY` down the page */
async function drag(type: string, on: Element, clientY = 0): Promise<Event> {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY });
  on.dispatchEvent(event);
  await nextTick();
  return event;
}
const names = () => (reorder.mock.calls[0][0] as { name: string }[]).map(({ name }) => name);

it('shows the order that a drag would make, and makes it when the row is let go', async () => {
  await draw();
  await drag('dragstart', byRole('button', 'Move a'));
  // Up to its middle, the row below stays below
  await drag('dragover', rows()[1], ROW_HEIGHT + 5);
  expect(drawn()).toEqual(['a', 'b', 'c']);
  await drag('dragover', rows()[1], ROW_HEIGHT + 15);
  await drag('dragover', rows()[2], 2 * ROW_HEIGHT + 15);
  expect(drawn()).toEqual(['b', 'c', 'a']);
  expect(reorder).not.toHaveBeenCalled();

  expect((await drag('drop', rows()[2])).defaultPrevented).toBe(true);
  expect(reorder).toHaveBeenCalledOnce();
  expect(names()).toEqual(['b', 'c', 'a']);
});

it('puts the rows back when one is let go outside of them', async () => {
  await draw();
  const handle = byRole('button', 'Move c');
  await drag('dragstart', handle);
  await drag('dragover', rows()[0], 5);
  expect(drawn()).toEqual(['c', 'a', 'b']);
  await drag('dragend', handle);
  expect(drawn()).toEqual(['a', 'b', 'c']);
  expect(reorder).not.toHaveBeenCalled();
});

it('leaves a drag of anything else to the page', async () => {
  await draw();
  expect((await drag('dragover', rows()[1], 35)).defaultPrevented).toBe(false);
  expect(drawn()).toEqual(['a', 'b', 'c']);
});

it('moves a row by its handle from the keyboard', async () => {
  await draw();
  byRole('button', 'Move b').focus();
  await press('ArrowUp', { altKey: true });
  expect(names()).toEqual(['b', 'a', 'c']);
});
