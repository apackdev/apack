// @vitest-environment jsdom
// What is open over the window is counted for as long as it is: a pane drawn over the page stays away meanwhile, and would
// stay away for good for a menu that is counted and gone
import { afterEach, expect, it } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
import { focusUnlessCovered, isAnyMenuOpen, useTrackedMenuOpen } from '../../src/fe/menu-state.ts';
import { mount, unmountAll } from '../../src/testing/fe.ts';

afterEach(unmountAll);

/** A menu in a row, and one elsewhere that stays */
async function drawRow() {
  const [isThere, row, other] = [ref(true), ref(false), ref(false)];
  const menu = (isOpen: typeof row) => defineComponent({ setup: () => (useTrackedMenuOpen(isOpen), () => h('p')) });
  const [Row, Other] = [menu(row), menu(other)];
  await mount(defineComponent({ setup: () => () => [isThere.value && h(Row), h(Other)] }));
  return { isThere, row, other };
}

it('is open while a menu is, whichever', async () => {
  const { row, other } = await drawRow();
  expect(isAnyMenuOpen.value).toBe(false);
  row.value = true;
  await nextTick();
  other.value = true;
  await nextTick();
  row.value = false;
  await nextTick();
  expect(isAnyMenuOpen.value).toBe(true);
  other.value = false;
  await nextTick();
  expect(isAnyMenuOpen.value).toBe(false);
});

it.each([
  ['is open', () => {}],
  ['closes', (row: { value: boolean }) => (row.value = false)],
])('is open no more once the row is taken away as its menu %s', async (_when, change) => {
  const { isThere, row } = await drawRow();
  row.value = true;
  await nextTick();
  expect(isAnyMenuOpen.value).toBe(true);
  change(row);
  isThere.value = false;
  await nextTick();
  expect(isAnyMenuOpen.value).toBe(false);
});

it('leaves another menu counted when a row is taken away as its own opens', async () => {
  const { isThere, row, other } = await drawRow();
  other.value = true;
  await nextTick();
  row.value = true;
  isThere.value = false;
  await nextTick();
  expect(isAnyMenuOpen.value).toBe(true);
});

it('keeps the focus from what is drawn beneath it', async () => {
  const { row } = await drawRow();
  let taken = 0;
  row.value = true;
  await nextTick();
  focusUnlessCovered(() => (taken += 1));
  expect(taken).toBe(0);
  row.value = false;
  await nextTick();
  focusUnlessCovered(() => (taken += 1));
  expect(taken).toBe(1);
});
