import { afterEach, expect, it, vi } from 'vitest';
import { fakeMonaco } from '../_support/monaco.ts';

// The window's colours, which a page without the app's stylesheet has none of
const followAppTheme = vi.hoisted(() => vi.fn());
vi.mock('../../src/monaco/internal/theme.ts', () => ({ followAppTheme }));

afterEach(() => {
  vi.doUnmock('monaco-editor');
  vi.resetModules();
  followAppTheme.mockReset();
});

it('loads and sets up Monaco once, however many editors ask for it', async () => {
  const { monaco } = fakeMonaco();
  vi.doMock('monaco-editor', () => monaco);
  const { loadMonaco } = await import('../../src/monaco/load.ts');
  expect(followAppTheme).not.toHaveBeenCalled();

  const [first, second] = await Promise.all([loadMonaco(), loadMonaco()]);
  expect(first).toBe(second);
  expect(await loadMonaco()).toBe(first);
  expect(followAppTheme.mock.calls).toEqual([[first]]);
});

it('tries again after a failure', async () => {
  const { monaco } = fakeMonaco();
  followAppTheme.mockImplementationOnce(() => {
    throw new Error('no such file');
  });
  vi.doMock('monaco-editor', () => monaco);
  const { loadMonaco } = await import('../../src/monaco/load.ts');

  await expect(Promise.all([loadMonaco(), loadMonaco()])).rejects.toThrow('no such file');
  expect(followAppTheme).toHaveBeenCalledOnce();
  await expect(loadMonaco()).resolves.toBeDefined();
});
