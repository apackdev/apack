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
  const shown = pool.ensure(terminalInfo(id as `${string}-${string}`));
  return { shownIn, shown, attachment: pool.attach(id, shownIn)! };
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

// Its host is drawn anew for much that happens as a terminal opens: a panel that comes in, a surface that connects again
it('keeps it for one whose host has let go, and gives it where that is shown next', async () => {
  const { attachment } = show('load-1');
  attachment.focus();
  attachment.release();
  const next = host();
  pool.attach('load-1', next);
  (await request()).arrive();
  await vi.waitFor(() => expect(views).toHaveLength(1));
  expect(next.contains(views[0]!.element)).toBe(true);
  expect(views[0]!.focused).toBe(1);
});

it.each([
  ['nor waits for it once the person has pressed somewhere else', () => document.body, 0],
  ['and goes on waiting for it after a press in its own place', (shownIn: HTMLElement) => shownIn, 1],
] as const)('takes a press for what the person means: %s', async (_name, where, focused) => {
  const { shownIn, attachment } = show('load-1');
  attachment.focus();
  where(shownIn).dispatchEvent(new Event('pointerdown', { bubbles: true }));
  (await request()).arrive();
  await vi.waitFor(() => expect(views).toHaveLength(1));
  expect(views[0]!.focused).toBe(focused);
});

it('draws none that is gone', async () => {
  const closed = show('load-2');
  show('load-1');
  pool.dispose('load-2');
  (await request()).arrive();
  await vi.waitFor(() => expect(views).toHaveLength(1));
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

it('says of a terminal that it can not be drawn', async () => {
  const { shown } = show('load-1');
  (await request()).fail();
  await vi.waitFor(() => expect(shown.undrawn).toBe('not-loaded'));

  // A page has one try, so it is said of the next terminal too
  const next = show('load-2');
  await vi.waitFor(() => expect(next.shown.undrawn).toBe('not-loaded'));
  expect(requests).toHaveLength(1);
  expect(views).toHaveLength(0);
});
