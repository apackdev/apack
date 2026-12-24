// The bar over a diff that offers the pieces of the change one at a time
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import DiffHunkBar from '#features/code/fe/canvas/DiffHunkBar.vue';
import { button, mount, unmountAll } from '../../../../_support/page.ts';
import { pressButton } from '../_support/on-screen.ts';

const HEADER = 'diff --git a/a.txt b/a.txt\nindex 1..2 100644\n--- a/a.txt\n+++ b/a.txt\n';
const TOP = {
  id: 'top',
  oldStart: 1,
  oldLines: 6,
  newStart: 1,
  newLines: 6,
  patch: `${HEADER}@@ -1,6 +1,6 @@\n a\n b\n-old\n+new\n c\n d\n e\n`,
};
const BOTTOM = {
  id: 'bottom',
  oldStart: 32,
  oldLines: 7,
  newStart: 32,
  newLines: 7,
  patch: `${HEADER}@@ -32,7 +32,7 @@\n a\n b\n c\n-old\n+new\n d\n e\n f\n`,
};

afterEach(unmountAll);

const text = () => document.body.textContent;

async function bar(given: { staged?: boolean; unsaved?: boolean; busy?: boolean } = {}) {
  const props = reactive({
    hunks: [TOP, BOTTOM],
    staged: false,
    unsaved: false,
    busy: false,
    ...given,
    onApply: vi.fn(),
    onReveal: vi.fn(),
  });
  await mount(DiffHunkBar, props);
  return props;
}

it('names the piece it is on and stages that one', async () => {
  const { onApply } = await bar();
  expect(text()).toContain('Change 1 of 2 · line 3');
  await pressButton('Stage this change');
  expect(onApply).toHaveBeenCalledWith(TOP);
});

it('moves to the next piece, goes to where it changed, and comes round to the first again', async () => {
  const { onReveal, onApply } = await bar();
  await pressButton('Next change');
  expect(text()).toContain('Change 2 of 2 · line 35');
  expect(onReveal).toHaveBeenLastCalledWith(35);
  await pressButton('Stage this change');
  expect(onApply).toHaveBeenCalledWith(BOTTOM);

  await pressButton('Next change');
  expect(text()).toContain('Change 1 of 2');
});

it('offers to take a piece back when the pieces are of what is staged', async () => {
  await bar({ staged: true });
  expect(button('Unstage this change').disabled).toBe(false);
});

// The pieces are of the file as it was saved, and an edit not yet saved is in none of them
it('offers nothing to stage while the tab holds edits that are not saved, and says why', async () => {
  await bar({ unsaved: true });
  expect(text()).toContain('Save the file');
  expect(text()).not.toContain('Stage this change');
});

it('stays on a piece that exists when the one it was on is staged', async () => {
  const props = await bar();
  await pressButton('Next change');
  props.hunks = [TOP];
  await nextTick();
  expect(text()).toContain('Change 1 of 1 · line 3');
});
