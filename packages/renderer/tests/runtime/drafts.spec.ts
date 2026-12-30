// What is typed in a window, on its way to the main process, which keeps it on disk: gathered while the person types, and
// written down at once when the window closes.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openDrafts } from '@/runtime/drafts';
import { windowPrompts } from '@/runtime/prompts';

const read = vi.fn<(surface?: string) => Promise<[string, unknown][]>>();
const keep = vi.fn<(name: string, draft: unknown) => Promise<void>>();

beforeEach(() => {
  vi.useFakeTimers();
  read.mockResolvedValue([]);
  keep.mockResolvedValue();
  Object.assign(window, { electronAPI: { drafts: { read, keep } } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  for (const notice of windowPrompts.notices.slice()) windowPrompts.dismiss(notice);
  delete (window as { electronAPI?: unknown }).electronAPI;
});

const soon = () => vi.advanceTimersByTimeAsync(1000);

it('has what this window was told before, asked for by the surface that a popout shows', async () => {
  read.mockResolvedValue([['note', { title: 'Typed' }]]);
  const drafts = await openDrafts('pack/notes');
  expect(read).toHaveBeenCalledWith('pack/notes');
  expect([[...drafts.names()], drafts.get('note'), drafts.get('other')]).toEqual([['note'], { title: 'Typed' }, undefined]);
});

it('writes each down once while the person types, as it is by then', async () => {
  const drafts = await openDrafts(undefined);
  drafts.set('note', 'H');
  drafts.set('note', 'He');
  drafts.set('other', 1);
  expect([drafts.get('note'), keep.mock.calls]).toEqual(['He', []]);
  drafts.set('note', 'Hey');
  await soon();
  expect(keep.mock.calls).toEqual([
    ['note', 'Hey'],
    ['other', 1],
  ]);
  await soon();
  expect(keep, 'and not again').toHaveBeenCalledTimes(2);
});

it.each(['beforeunload', 'pagehide'])('writes down at once what is left as the window closes (%s)', async (end) => {
  const drafts = await openDrafts(undefined);
  drafts.set('note', 'Hey');
  window.dispatchEvent(new Event(end));
  expect(keep.mock.calls).toEqual([['note', 'Hey']]);
});

it('lets go of what is saved, and says nothing of what it never had', async () => {
  read.mockResolvedValue([['note', 'Hey']]);
  const drafts = await openDrafts(undefined);
  drafts.set('note', undefined);
  drafts.set('never there', undefined);
  expect([[...drafts.names()], drafts.get('note')]).toEqual([[], undefined]);
  await soon();
  expect(keep.mock.calls).toEqual([['note', undefined]]);
});

it('tells the person once when nothing can be written down, and tries again with what they type next', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  keep.mockRejectedValue(new Error('ENOSPC'));
  const drafts = await openDrafts(undefined);
  drafts.set('note', 'One');
  await soon();
  drafts.set('other', 'Two');
  await soon();
  expect(windowPrompts.notices.map(({ title }) => title)).toEqual(["Couldn't keep your unsaved changes"]);

  keep.mockClear();
  keep.mockResolvedValue();
  drafts.set('other', 'Three');
  await soon();
  expect(keep.mock.calls).toEqual(
    expect.arrayContaining([
      ['note', 'One'],
      ['other', 'Three'],
    ]),
  );
});

it('opens with nothing where what was typed before cannot be read, or outside an app window', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {});
  read.mockRejectedValue(new Error('EACCES'));
  expect([...(await openDrafts(undefined)).names()]).toEqual([]);
  expect(said).toHaveBeenCalledOnce();

  delete (window as { electronAPI?: unknown }).electronAPI;
  const drafts = await openDrafts(undefined);
  drafts.set('note', 'Hey');
  await soon();
  expect(drafts.get('note')).toBe('Hey');
});
