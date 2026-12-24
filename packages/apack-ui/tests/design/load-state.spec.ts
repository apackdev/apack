// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { mount, unmountAll } from '@apackdev/sdk/testing/fe';
import LoadState, { type Loading } from '../../src/design/LoadState.vue';

afterEach(unmountAll);

/** What is loaded by hand: a view as a component reads it */
function loading(error?: string, data?: unknown) {
  type One = { data?: unknown; error?: string; refresh: ReturnType<typeof vi.fn> };
  const one = reactive({ data, error, refresh: vi.fn(() => (one.error = undefined)) }) as One;
  return one satisfies Loading;
}

const said = (root: ParentNode, role: 'status' | 'alert') => root.querySelector(`[role="${role}"]`)?.textContent.trim();
function tryAgain(root: ParentNode) {
  root.querySelector('button')!.click();
  return nextTick();
}

it('says what is loaded, and nothing of what may be wrong', async () => {
  const root = await mount(LoadState, { of: loading(), what: 'the log' });
  expect(said(root, 'status')).toBe('Loading the log');
  expect(said(root, 'alert')).toBeUndefined();
});

it('says why it could not be loaded, and loads it again when asked to', async () => {
  const log = loading('The file is gone');
  const root = await mount(LoadState, { of: log, what: 'the log' });
  expect(said(root, 'alert')).toMatch(/Couldn’t load the log.*The file is gone.*Try again/);
  expect(said(root, 'status')).toBeUndefined();

  await tryAgain(root);
  expect(log.refresh).toHaveBeenCalledOnce();
  expect(said(root, 'status')).toBe('Loading the log');
});

it('is nothing once all of it is there, be it that there is none', async () => {
  const [flows, runs] = [loading(undefined, []), loading()];
  const root = await mount(LoadState, { of: [flows, runs], what: 'the runs' });
  expect(said(root, 'status')).toBe('Loading the runs');
  runs.data = null;
  await nextTick();
  expect(root.textContent).toBe('');
});

it('says over what is still there that it could not be loaded again, for as long as that is so', async () => {
  const log = loading('The file is gone', ['a line']);
  const root = await mount(LoadState, { of: log, what: 'the log' });
  expect(said(root, 'alert')).toMatch(/Couldn’t load the log again: The file is gone.*Try again/);
  await tryAgain(root);
  expect(log.refresh).toHaveBeenCalledOnce();
  expect(root.textContent).toBe('');
});

it('loads again those of several that failed, and no other', async () => {
  const [runs, flows, scripts] = [loading(), loading('No flows'), loading('No scripts')];
  const root = await mount(LoadState, { of: [runs, flows, scripts], what: 'the runs' });
  expect(said(root, 'alert')).toContain('No flows');
  await tryAgain(root);
  expect([runs, flows, scripts].map(({ refresh }) => refresh.mock.calls.length)).toEqual([0, 1, 1]);
});

it('has nothing to press where it loads again by itself', async () => {
  const root = await mount(LoadState, { of: { error: 'The backend is disconnected' }, what: 'the settings' });
  expect(said(root, 'alert')).toContain('The backend is disconnected');
  expect(root.querySelector('button')).toBeNull();
});

it('offers what else can be done where it failed', async () => {
  const slots = { default: () => 'Open as code' };
  expect((await mount(LoadState, { of: loading('It is a folder'), what: 'the file' }, slots)).textContent).toContain('Open as code');
  expect((await mount(LoadState, { of: loading(), what: 'the file' }, slots)).textContent).not.toContain('Open as code');
});
