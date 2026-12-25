// What the toolbar says about what needs the person, and the list it opens
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import type { WindowAttention } from '@apackdev/host/fe';
import { byRole, mount, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import AttentionButton from '@/views/attention/AttentionButton.vue';

afterEach(unmountAll);

const item = (id: string, reason: WindowAttention['reason'], more: Partial<WindowAttention> = {}): WindowAttention => ({
  id,
  key: `core/threads/${id}`,
  from: 'core/threads',
  reason,
  title: id,
  since: Date.now() - 5 * 60_000,
  open: { type: 'OPEN', id },
  ...more,
});
const ASKS = item('Parser', 'permission', { detail: 'npm run **build**' });
const WAITS = item('Terminal 2', 'waiting');
const FAILED = item('Release notes', 'error', { detail: 'The connection was closed' });
const DONE = item('Sign-in', 'done');
const TOLD = item('Good morning', 'notice', { detail: 'Three threads are open' });
const BROKEN = "Couldn't check Code: No such table";

const button = () => document.querySelector<HTMLButtonElement>('button[aria-haspopup]')!;
const rows = () => Array.from(document.querySelectorAll('li button'));

async function open(items: readonly WindowAttention[], problems: string[] = []) {
  const opened = vi.fn((_key: string) => document.activeElement);
  await mount(AttentionButton, { items, problems, onOpen: opened });
  button().focus();
  button().click();
  await settle();
  return opened;
}

it.each([
  { items: [], problems: [], says: 'Needs you: nothing', count: '' },
  { items: [ASKS, WAITS, FAILED, DONE], problems: [], says: 'Needs you: 2 waiting', count: '2' },
  { items: [FAILED, DONE, TOLD], problems: [], says: 'Needs you: 3 new', count: '' },
  { items: [], problems: [BROKEN], says: 'Needs you: nothing, 1 problem', count: '' },
])('says $says, and counts only what waits', async ({ items, problems, says, count }) => {
  await mount(AttentionButton, { items, problems });
  expect(button().getAttribute('aria-label')).toBe(says);
  expect(button().textContent).toBe(count);
});

it('says that nothing needs the person', async () => {
  await open([]);
  expect(byRole('dialog', 'Needs you: nothing').textContent).toContain('Nothing needs you');
});

it('says what keeps a feature from listing any, and then not that nothing needs the person', async () => {
  await open([], [BROKEN]);
  const list = byRole('dialog', 'Needs you: nothing, 1 problem');
  expect(list.textContent).toContain(BROKEN);
  expect(list.textContent).not.toContain('Nothing needs you');
});

it('goes on saying for how long while it is open', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  onTestFinished(() => void vi.useRealTimers());
  await open([{ ...WAITS, since: Date.now() - 5 * 60_000 }]);
  expect(rows()[0]!.textContent).toContain('5m ago');
  vi.advanceTimersByTime(2 * 60_000);
  await settle();
  expect(rows()[0]!.textContent).toContain('7m ago');
});

it('lists each as it is given, with why, its own words as they are, and for how long', async () => {
  await open([ASKS, WAITS, FAILED, DONE, TOLD, { ...TOLD, detail: undefined }]);
  expect(rows().map((row) => row.getAttribute('aria-label'))).toEqual([
    'Parser, Needs your permission: npm run **build**, 5m ago',
    'Terminal 2, Waiting for you, 5m ago',
    'Release notes, Failed: The connection was closed, 5m ago',
    'Sign-in, Finished, 5m ago',
    'Good morning, Three threads are open, 5m ago',
    'Good morning, 5m ago',
  ]);
  expect(rows()[0]!.textContent).toContain('Needs your permission: npm run **build**');
});

it('goes through them with the arrows, and opens one once the list is closed and the focus is back', async () => {
  const opened = await open([ASKS, WAITS, DONE]);
  expect(document.activeElement).toBe(rows()[0]);
  await press('ArrowDown');
  expect(document.activeElement).toBe(rows()[1]);
  await press('ArrowUp');
  await press('ArrowUp');
  expect(document.activeElement).toBe(rows()[2]);
  await press('ArrowDown');
  await press('ArrowDown');

  (document.activeElement as HTMLElement).click();
  await settle();
  expect(rows()).toEqual([]);
  expect(opened).toHaveBeenCalledExactlyOnceWith(WAITS.key);
  expect(opened).toHaveReturnedWith(button());
});
