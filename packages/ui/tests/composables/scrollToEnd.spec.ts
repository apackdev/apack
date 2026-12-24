// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { scrollToEnd } from '../../src/composables/scrollToEnd.ts';

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['moves to the end', false, 'smooth'],
  ['is there at once for who asked for less motion', true, 'instant'],
])('%s', (_what, asksForLess, behavior) => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' && asksForLess }));
  const box = document.createElement('div');
  Object.defineProperty(box, 'scrollHeight', { value: 900 });
  box.scrollTo = vi.fn();
  scrollToEnd(box);
  expect(box.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 900, behavior });
});
