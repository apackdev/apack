import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resolveName } from '@apackdev/sdk/ids';
import { startFeTestRuntime } from '@apackdev/sdk/testing/fe';
import { windowPrompts } from '@/runtime/prompts';
import { popOut } from '@/views/layout/popout';

const notes = { id: resolveName('notes', 'default-setup'), label: 'Notes' };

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
  await popOut(notes);
  expect(popout).toHaveBeenCalledExactlyOnceWith('default-setup/notes', 'Notes');
  expect(windowPrompts.notices).toEqual([]);
});

it('says so when the window can’t be opened, with the reason', async () => {
  vi.stubGlobal('electronAPI', { surfaces: { popout: () => Promise.reject(new Error('ERR_CONNECTION_REFUSED')) } });
  await popOut(notes);
  expect(windowPrompts.notices).toEqual([
    expect.objectContaining({ kind: 'error', title: expect.stringContaining('Notes'), text: 'ERR_CONNECTION_REFUSED' }),
  ]);
});
