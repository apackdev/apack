import { afterEach, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import ResizeHandle from '#features/database/fe/components/ResizeHandle.vue';
import { mount, press, unmountAll } from '../../../../_support/page.ts';

afterEach(unmountAll);

it.each([
  ['vertical', 'ArrowRight', 'ArrowLeft'],
  ['horizontal', 'ArrowDown', 'ArrowUp'],
] as const)('a %s line moves with the arrows along its axis, and no further than its ends', async (orientation, larger, smaller) => {
  const props = reactive({
    label: 'Resize results',
    orientation,
    value: 100,
    min: 90,
    max: 130,
    step: 20,
    'onUpdate:value': (value: number) => {
      props.value = value;
    },
  });
  await mount(ResizeHandle, props);
  const line = document.querySelector<HTMLElement>('[role="separator"]')!;
  line.focus();

  await press(larger);
  expect(props.value).toBe(120);
  await press(larger);
  expect(props.value).toBe(130);
  await press(smaller);
  expect(props.value).toBe(110);
  await press('Home');
  expect(props.value).toBe(90);
  await press('End');
  expect(props.value).toBe(130);
  expect(line.getAttribute('aria-valuenow')).toBe('130');
});

it('leaves every other key to the page', async () => {
  const moved = vi.fn();
  await mount(ResizeHandle, {
    label: 'Resize results',
    orientation: 'vertical',
    value: 100,
    min: 90,
    max: 130,
    step: 20,
    'onUpdate:value': moved,
  });
  document.querySelector<HTMLElement>('[role="separator"]')!.focus();

  for (const key of ['ArrowUp', 'ArrowDown', 'Enter', 'a']) await press(key);

  expect(moved).not.toHaveBeenCalled();
});
