// @vitest-environment jsdom
// What still waits when the component that asked for it goes away: a save is made, and anything else is dropped
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { mount, unmountAll } from '@apackdev/sdk/testing/fe';
import { useDebounce, useDebouncedSave } from '../../src/composables/useDebounce.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  unmountAll();
  vi.useRealTimers();
});

async function typing(use: typeof useDebounce) {
  const called = vi.fn();
  let field!: ReturnType<typeof useDebounce<[string]>>;
  await mount(
    defineComponent({
      setup() {
        field = use((text: string) => called(text, document.body.contains(document.querySelector('p'))), 500);
        return () => h('p');
      },
    }),
  );
  return { called, field };
}

it('saves what was typed last when the component goes before the wait is over, once and while it is still there', async () => {
  const { called, field } = await typing(useDebouncedSave);
  field.debounced('fir');
  field.debounced('first');

  unmountAll();
  expect(called).toHaveBeenCalledExactlyOnceWith('first', true);
  vi.advanceTimersByTime(1000);
  expect(called).toHaveBeenCalledOnce();
});

it('saves nothing when the component goes with nothing waiting', async () => {
  const { called, field } = await typing(useDebouncedSave);
  field.debounced('first');
  vi.advanceTimersByTime(500);
  field.debounced('taken back');
  field.cancel();

  unmountAll();
  expect(called.mock.calls.map(([text]) => text)).toEqual(['first']);
});

it('saves at once what is asked for after the component has gone, as by a save that was just answered', async () => {
  const { called, field } = await typing(useDebouncedSave);
  unmountAll();
  field.debounced('the rest');
  expect(called).toHaveBeenCalledExactlyOnceWith('the rest', false);
});

it('drops a call that is no save', async () => {
  const { called, field } = await typing(useDebounce);
  field.debounced('a search');

  unmountAll();
  vi.advanceTimersByTime(1000);
  expect(called).not.toHaveBeenCalled();
});
