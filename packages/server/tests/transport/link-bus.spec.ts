// What a window's connection is served: what it tells and asks reaches the features as that window's, what they say back
// reaches whoever it is for, and closing the window ends what was done for it. In which order is `order.spec.ts`'s.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { untypedBroadcast } from '@apackdev/sdk/events';
import { takeSystemErrors, testRootEvents } from '@apackdev/sdk/testing';
import { MEMOS, startMemoApp } from '../_support/memo-app.ts';

const app = startMemoApp();
/** Lets everything on the links in memory arrive */
const arrived = () => new Promise((resolve) => setTimeout(resolve, 0));

type Window = ReturnType<typeof app.openWindow>;
let windows: Window[];
/** Two windows, once both are connected and have heard that they are */
async function openTwo() {
  const two: [Window, Window] = [app.openWindow('window:1'), app.openWindow('window:2')];
  windows = two;
  await arrived();
  for (const { heard } of two) heard.length = 0;
  return two;
}

const undo: Array<() => void> = [];
beforeEach(() => {
  windows = [];
  app.waiting.length = 0;
});
afterEach(async () => {
  for (const stop of undo.splice(0)) stop();
  for (const window of windows) window.close();
  await arrived();
  takeSystemErrors();
});

it('tells the feature what a window told it, as that window’s, with who sent it', async () => {
  const [window] = await openTwo();
  const told: unknown[] = [];
  undo.push(testRootEvents.onSystemSend((message, client) => told.push([message, client])));
  // Whatever the event says of itself: the connection is the one it came on
  window.backend.tell(MEMOS, { type: 'ADD', text: 'milk', client: 'window:2' }, { cause: 'memo-pack' });
  await arrived();
  expect(told).toEqual([[{ to: MEMOS, event: { type: 'ADD', text: 'milk', client: 'window:2' }, by: 'memo-pack' }, 'window:1']]);
});

it('tells every window what a feature broadcasts, and one window what is sent to it', async () => {
  const [first, second] = await openTwo();
  first.backend.tell(MEMOS, { type: 'SHOW_ME' });
  untypedBroadcast(MEMOS, { type: 'ADDED', text: 'bread' });
  await arrived();
  expect(first.heard).toEqual(
    expect.arrayContaining([
      ['told', MEMOS, { type: 'SHOWN' }],
      ['told', MEMOS, { type: 'ADDED', text: 'bread' }],
    ]),
  );
  expect(second.heard).toEqual([['told', MEMOS, { type: 'ADDED', text: 'bread' }]]);
});

it('tells the window alone that nothing takes what it told', async () => {
  const [first, second] = await openTwo();
  first.backend.tell('memo-pack/nobody', { type: 'ADD', text: 'a secret' });
  await arrived();
  expect(JSON.stringify(first.heard)).not.toContain('a secret');
  expect(first.heard).toEqual([
    [
      'told',
      'host/application',
      expect.objectContaining({
        type: 'SYSTEM_ERROR',
        title: "Couldn't send ADD to memo-pack/nobody",
        message: 'Unknown system: "memo-pack/nobody"',
      }),
      'bus',
    ],
  ]);
  expect(second.heard).toEqual([]);
});

it('answers and refuses whoever asked, and nobody else hears of it', async () => {
  const [first, second] = await openTwo();
  first.ask('CREATE', { text: 'eggs' });
  await arrived();
  second.ask('CREATE', { text: 'eggs' });
  second.ask('create', { text: 'eggs' });
  second.ask('SUM');
  await arrived();
  const answered = ({ heard }: typeof first) => heard.filter(([kind]) => kind === 'answered');
  expect(answered(first)).toEqual([['answered', 'CREATE', 'eggs']]);
  expect(answered(second)).toEqual([
    ['answered', 'CREATE', 'taken'],
    ['answered', 'create', 'taken'],
    ['answered', 'SUM', 'unavailable'],
  ]);
});

// The name of an ask travels beside its arguments, so one of them may have any name, that of an event's own field included
it.each(['ECHO', 'echo'])('hands %s its arguments as the window gave them, one called type too', async (name) => {
  const [window] = await openTwo();
  window.ask(name, { type: 'note', name: 'milk' });
  await arrived();
  expect(window.heard).toEqual([['answered', name, { type: 'note', name: 'milk' }]]);
});

// The one of the system and the one of a command are asked alike
it.each(['WAIT', 'wait'])('says what comes before the answer of %s to whoever asked, at the same time as another', async (name) => {
  const [first, second] = await openTwo();
  first.ask(name);
  second.ask(name);
  await arrived();
  expect(app.waiting.map(({ by }) => by)).toEqual(['window:1', 'window:2']);
  app.waiting[1]!.answer('second');
  await arrived();
  expect(first.heard).toEqual([['said', name, 'waiting']]);
  expect(second.heard).toEqual([
    ['said', name, 'waiting'],
    ['answered', name, 'second'],
  ]);
});

it.each(['WAIT', 'wait'])(
  'stops %s when whoever asked leaves it, and all a window asked when it closes, and no other window’s',
  async (name) => {
    const [first, second] = await openTwo();
    const leave = first.ask(name);
    first.ask(name);
    second.ask(name);
    await arrived();
    const stopped = () => app.waiting.map(({ signal }) => signal.aborted);
    expect(stopped()).toEqual([false, false, false]);
    leave();
    await arrived();
    expect(stopped()).toEqual([true, false, false]);
    first.close();
    await arrived();
    expect(stopped()).toEqual([true, true, false]);
    app.waiting[2]!.answer('still here');
    await arrived();
    expect(second.heard.at(-1)).toEqual(['answered', name, 'still here']);
  },
);

it('is two frames on the port for one ask: the ask, and its answer', async () => {
  const [window, other] = await openTwo();
  window.takeFrames();
  other.takeFrames();
  window.ask('COUNT');
  await arrived();
  expect(window.takeFrames()).toEqual([
    { direction: 'out', kind: 'ask', size: expect.any(Number) },
    { direction: 'in', kind: 'answer', size: expect.any(Number) },
  ]);
  expect(other.takeFrames()).toEqual([]);
});

it('stops following for a window that stops, or closes', async () => {
  const [first, second] = await openTwo();
  const following = first.follow();
  first.follow();
  second.follow();
  await arrived();
  expect(app.views.stats()).toEqual({ views: 1, subscriptions: 3 });
  following.stop();
  await arrived();
  expect(app.views.stats()).toEqual({ views: 1, subscriptions: 2 });
  first.close();
  await arrived();
  expect(app.views.stats()).toEqual({ views: 1, subscriptions: 1 });
});

it('says when a connection starts and ends, once for each', async () => {
  const said: string[] = [];
  undo.push(
    testRootEvents.onConnected(() => said.push('connected')),
    testRootEvents.onConnectionEnded((client) => said.push(`${client} ended`)),
  );
  const [first] = await openTwo();
  first.close();
  await arrived();
  expect(said).toEqual(['connected', 'connected', 'window:1 ended']);
});

it('logs what a window asks and tells by its name alone, since what it holds may be a secret', async () => {
  const logged = vi.fn();
  undo.push(testRootEvents.onLog(logged));
  const [window] = await openTwo();
  window.ask('CREATE', { text: 'sk-ant-one' });
  window.backend.tell(MEMOS, { type: 'ADD', text: 'sk-ant-two' });
  window.backend.tell(MEMOS, 'sk-ant-three');
  await arrived();
  expect(logged.mock.calls.map(([{ message, meta }]) => [message, meta])).toEqual([
    ['→ Asked: "CREATE"', { to: MEMOS }],
    ['→ Incoming: "ADD"', { to: MEMOS }],
    ['Dropped malformed link tell frame', { to: MEMOS, connectionId: 'window:1' }],
  ]);
});
