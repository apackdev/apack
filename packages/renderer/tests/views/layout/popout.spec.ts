import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { resolveName } from '@apackdev/sdk/define';
import { startFeTestRuntime } from '@apackdev/sdk/testing/fe';
import { windowPrompts } from '@/runtime/prompts';
import { popOut, useDraftsLeft } from '@/views/layout/popout';

const pages = { id: resolveName('pages', 'default-setup'), label: 'Pages' };

let stopHost: () => void;
beforeEach(() => {
  stopHost = startFeTestRuntime({ prompts: windowPrompts });
});
afterEach(() => {
  for (const notice of windowPrompts.notices.slice()) windowPrompts.dismiss(notice);
  vi.unstubAllGlobals();
  stopHost();
});

it('asks for the window of a surface, and says nothing when it is there', async () => {
  const popout = vi.fn(async () => {});
  vi.stubGlobal('electronAPI', { surfaces: { popout } });
  await popOut(pages);
  expect(popout).toHaveBeenCalledExactlyOnceWith('default-setup/pages');
  expect(windowPrompts.notices).toEqual([]);
});

it('says so when the window can’t be opened, with the reason', async () => {
  vi.stubGlobal('electronAPI', { surfaces: { popout: () => Promise.reject(new Error('ERR_CONNECTION_REFUSED')) } });
  await popOut(pages);
  expect(windowPrompts.notices).toEqual([
    expect.objectContaining({ kind: 'error', title: expect.stringContaining('Pages'), text: 'ERR_CONNECTION_REFUSED' }),
  ]);
});

it('says of one that was closed with something unsaved in it that this is kept, and opens it again', () => {
  const popout = vi.fn(async () => {});
  let closes: (surface: string) => void = () => {};
  const stop = vi.fn();
  vi.stubGlobal('electronAPI', { surfaces: { popout }, drafts: { onLeft: (heard: typeof closes) => ((closes = heard), stop) } });
  const window = effectScope();
  window.run(() => useDraftsLeft((id) => (id === pages.id ? pages : undefined)));

  closes('gone/surface');
  expect(windowPrompts.notices, 'its pack was removed meanwhile').toEqual([]);
  closes(pages.id);
  expect(windowPrompts.notices).toEqual([expect.objectContaining({ kind: 'info', title: 'Your unsaved changes in Pages are kept' })]);
  windowPrompts.notices[0]!.action!.run();
  expect(popout).toHaveBeenCalledExactlyOnceWith(pages.id);
  window.stop();
  expect(stop).toHaveBeenCalledOnce();
});
