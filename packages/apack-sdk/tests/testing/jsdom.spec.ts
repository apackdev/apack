// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { startFeTestRuntime, stopFeTestRuntime } from '../../src/testing/fe.ts';

afterEach(stopFeTestRuntime);

it('gives a component drawn by a spec of its own what a browser has and jsdom does not', () => {
  expect(globalThis).not.toHaveProperty('ResizeObserver');
  startFeTestRuntime();
  expect(() => new ResizeObserver(() => {}).observe(document.body)).not.toThrow();
});
