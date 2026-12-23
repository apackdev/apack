import { afterEach, expect, it, vi } from 'vitest';
import { fakeMonaco } from '../_support/monaco.ts';

afterEach(() => {
  vi.doUnmock('monaco-editor');
  vi.resetModules();
});

it('loads and sets up Monaco once, however many editors ask for it', async () => {
  const { monaco } = fakeMonaco();
  const themed = vi.spyOn(monaco.editor, 'setTheme');
  vi.doMock('monaco-editor', () => monaco);
  const { loadMonaco } = await import('../../src/monaco/load.ts');
  expect(themed).not.toHaveBeenCalled();

  const [first, second] = await Promise.all([loadMonaco(), loadMonaco()]);
  expect(first).toBe(second);
  expect(await loadMonaco()).toBe(first);
  expect(themed).toHaveBeenCalledOnce();
});

it('tries again after a failure', async () => {
  const { monaco } = fakeMonaco();
  const setUp = vi.spyOn(monaco.editor, 'defineTheme').mockImplementationOnce(() => {
    throw new Error('no such file');
  });
  vi.doMock('monaco-editor', () => monaco);
  const { loadMonaco } = await import('../../src/monaco/load.ts');

  await expect(Promise.all([loadMonaco(), loadMonaco()])).rejects.toThrow('no such file');
  expect(setUp).toHaveBeenCalledOnce();
  await expect(loadMonaco()).resolves.toBeDefined();
});
