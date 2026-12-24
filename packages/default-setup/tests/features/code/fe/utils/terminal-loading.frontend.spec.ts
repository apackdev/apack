// Terminals before what draws them is there: the pool is in the window from its start, and the drawing comes with the
// first terminal that is shown. A case decides when it arrives, and whether it does.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { terminalInfo } from '../_support/terminal-host.ts';
import { fakeStream, settled, viewModule, views } from '../_support/terminal-view.ts';

type Pool = (typeof import('#features/code/fe/utils/terminal-pool.ts'))['terminalPool'];

let pool: Pool;
let stopRuntime: () => void;
/** The requests for the drawing, each to be answered or refused */
let requests: Array<{ arrive(): void; fail(): void }>;

beforeEach(async () => {
  vi.resetModules();
  views.length = 0;
  requests = [];
  vi.doMock('@apackdev/terminal-view', () => {
    const { promise, resolve, reject } = Promise.withResolvers<object>();
    requests.push({ arrive: () => resolve(viewModule()), fail: () => reject(new Error('no such file')) });
    return promise;
  });
  stopRuntime = (await import('@apackdev/sdk/testing')).startFeTestRuntime({ terminalViews: fakeStream });
  pool = (await import('#features/code/fe/utils/terminal-pool.ts')).terminalPool;
});
afterEach(() => {
  pool.disposeAll();
  stopRuntime();
  vi.doUnmock('@apackdev/terminal-view');
  document.body.replaceChildren();
});

const request = (n = 0) => vi.waitUntil(() => requests[n]);
const host = () => document.body.appendChild(document.createElement('div'));
/** Shows a terminal as a host does */
function show(id: string) {
  const shownIn = host();
  pool.ensure(terminalInfo(id as `${string}-${string}`));
  return { shownIn, attachment: pool.attach(id, shownIn)! };
}

it('asks for the drawing with the first terminal that is shown, and not for one that is only described', async () => {
  pool.syncProcesses([terminalInfo('load-1')]);
  // As many turns as a module that is there already takes to load
  await import('#features/code/fe/utils/terminal-pool.ts');
  expect(requests).toHaveLength(0);

  const first = show('load-1');
  const second = show('load-2');
  (await request()).arrive();
  await vi.waitFor(() => expect(views).toHaveLength(2));
  expect(first.shownIn.contains(views[0]!.element)).toBe(true);
  expect(second.shownIn.contains(views[1]!.element)).toBe(true);

  // There from now on: the next one is drawn as it is shown
  show('load-3');
  await settled();
  expect(views).toHaveLength(3);
  expect(requests).toHaveLength(1);
});

it('gives the keyboard to the terminal that was asked for last', async () => {
  const [canvas, panel] = [show('load-1'), show('load-2')];
  panel.attachment.focus();
  canvas.attachment.focus();
  (await request()).arrive();
  await vi.waitFor(() => expect(views.map((view) => view.focused)).toEqual([1, 0]));
});

it('gives it to the one a person went to before it was on the screen', async () => {
  pool.focus('load-2');
  show('load-1');
  show('load-2');
  (await request()).arrive();
  await vi.waitFor(() => expect(views.map((view) => view.focused)).toEqual([0, 1]));
});

it('gives it to none whose host has let go, and draws none that is gone', async () => {
  const [left, closed] = [show('load-1'), show('load-2')];
  left.attachment.focus();
  left.attachment.release();
  // The host that shows it next doesn't ask for the keyboard
  const next = host();
  pool.attach('load-1', next);
  pool.dispose('load-2');
  (await request()).arrive();
  await vi.waitFor(() => expect(views).toHaveLength(1));
  expect(next.contains(views[0]!.element)).toBe(true);
  expect(views[0]!.focused).toBe(0);
  expect(closed.shownIn.childElementCount).toBe(0);
});

it('leaves the keyboard where it is when a terminal that had no shell gets one', async () => {
  const info = terminalInfo('load-1');
  pool.ensure({ ...info, session: undefined });
  pool.attach('load-1', host())!.focus();
  pool.describe(info);
  (await request()).arrive();
  await vi.waitFor(() => expect(views).toHaveLength(1));
  expect(views[0]!.focused).toBe(0);
});

it('says on a terminal that it can not be drawn', async () => {
  const { shownIn } = show('load-1');
  const notice = (inside: HTMLElement) => inside.querySelector<HTMLElement>('[data-terminal-notice="unreachable"]')?.textContent;
  (await request()).fail();
  await vi.waitFor(() => expect(notice(shownIn)).toContain('could not be loaded'));

  // A page has one try, so the next terminal says the same
  const next = show('load-2');
  await vi.waitFor(() => expect(notice(next.shownIn)).toContain('could not be loaded'));
  expect(requests).toHaveLength(1);
  expect(views).toHaveLength(0);
});
