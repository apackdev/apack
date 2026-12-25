// @vitest-environment jsdom
// Moving a panel's edge without a mouse
import { afterEach, expect, it, vi } from 'vitest';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import PanelResizer from '../../src/design/PanelResizer.vue';

afterEach(unmountAll);

async function resizer(orientation: 'horizontal' | 'vertical') {
  const resized = vi.fn();
  const clicked = vi.fn();
  await mount(PanelResizer, { orientation, label: 'Resize the list', onResize: resized, onClick: clicked });
  byRole('separator', 'Resize the list').focus();
  return { resized, clicked };
}

it.each([
  ['horizontal', 'ArrowLeft', 'ArrowRight'],
  ['vertical', 'ArrowUp', 'ArrowDown'],
] as const)("moves a %s layout's edge with %s and %s", async (orientation, back, forward) => {
  const { resized } = await resizer(orientation);

  await press(forward);
  await press(back);

  const [[after], [before]] = resized.mock.calls;
  expect(after).toBeGreaterThan(0);
  expect(before).toBe(-after);
});

it('leaves the arrows across it alone, and takes Enter as a click', async () => {
  const { resized, clicked } = await resizer('horizontal');

  expect(await press('ArrowUp')).toBe(true);
  expect(resized).not.toHaveBeenCalled();
  await press('Enter');
  expect(clicked).toHaveBeenCalledOnce();
});
