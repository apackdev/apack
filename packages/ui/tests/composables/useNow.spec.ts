// @vitest-environment jsdom
// The time that a component shows, for as long as it is there
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h, nextTick, ref } from 'vue';
import { mount, unmountAll } from '@apackdev/sdk/testing/fe';
import { useNow } from '../../src/composables/useNow.ts';
import { formatRelativeTime } from '../../src/format.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  unmountAll();
  vi.useRealTimers();
});

async function shows(every?: () => number) {
  const start = Date.now();
  await mount({
    setup() {
      const now = useNow(every);
      return () => h('p', formatRelativeTime(start, now.value));
    },
  });
  return () => document.querySelector('p')!.textContent;
}

it('goes on by itself, and stops with what shows it', async () => {
  const said = await shows();
  expect(said()).toBe('just now');
  await vi.advanceTimersByTimeAsync(2 * 60_000);
  expect(said()).toBe('2m ago');

  unmountAll();
  expect(vi.getTimerCount()).toBe(0);
});

it('is read as often as it is asked for, which can change', async () => {
  const every = ref(60 * 60_000);
  const said = await shows(() => every.value);
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(said()).toBe('just now');

  every.value = 60_000;
  await nextTick();
  await nextTick();
  expect(said(), 'at once').toBe('10m ago');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(said()).toBe('11m ago');
  expect(vi.getTimerCount(), 'the one before is gone').toBe(1);
});
