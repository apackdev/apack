import type { ElectronApplication } from '@playwright/test';
import { afterEach, expect, it, vi } from 'vitest';
import { giveOwnClipboard } from '../../src/testing/own-clipboard.ts';

afterEach(() => vi.unstubAllGlobals());

const clipboardOf = (name: string) => ({
  readText: vi.fn(async () => name),
  writeText: vi.fn(async (_text: string) => {}),
  read: vi.fn(),
  write: vi.fn(),
});

it("keeps what the app's main process and its windows copy from the system's clipboard, and what that holds from them", async () => {
  const main = clipboardOf('what the person copied');
  const page = clipboardOf('what the person copied');
  const system = [...Object.values({ ...main }), ...Object.values({ ...page })];
  // A window and the main process stand side by side here, each with a clipboard that is the system's to begin with
  vi.stubGlobal('navigator', { clipboard: page });
  await giveOwnClipboard({
    evaluate: async (run: (electron: unknown, arg: unknown) => unknown, arg: unknown) => run({ clipboard: main }, arg),
    windows: () => [],
    context: () => ({
      exposeFunction: async (name: string, run: unknown) => void vi.stubGlobal(name, run),
      addInitScript: async (run: () => void) => run(),
    }),
  } as unknown as ElectronApplication);

  expect(await page.readText()).toBe('');
  await navigator.clipboard.writeText('from a window');
  expect(await main.readText()).toBe('from a window');
  await main.writeText('from a program');
  expect(await navigator.clipboard.readText()).toBe('from a program');
  await navigator.clipboard.write([]);
  expect(await navigator.clipboard.read()).toEqual([]);
  for (const reaches of system) expect(reaches).not.toHaveBeenCalled();
});

it('leaves a window alone that has no clipboard', async () => {
  vi.stubGlobal('navigator', {});
  const loaded = { evaluate: vi.fn(async (run: () => void) => run()) };
  await giveOwnClipboard({
    evaluate: async () => undefined,
    windows: () => [loaded],
    context: () => ({ exposeFunction: async () => {}, addInitScript: async () => {} }),
  } as unknown as ElectronApplication);
  expect(loaded.evaluate).toHaveBeenCalledOnce();
});
