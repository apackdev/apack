// Things that are said one after another: they arrive in the order they were written, whatever each has to wait for, and
// the user is told of each that did not
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, ref, type EffectScope } from 'vue';
import type { IdOf } from '@apackdev/sdk/define';
import { fakePrompts, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing/fe';
import type { MessageReferences, ShownMessage } from '#features/threads/be/types.ts';
import { useSaying } from '#features/threads/fe/chat/composables/useSaying.ts';

const { ask, show, tell } = vi.hoisted(() => ({ ask: vi.fn(), show: vi.fn(), tell: vi.fn() }));
vi.mock('#generated/events.ts', () => ({ ask, sendToSurface: show, tell }));

const STARTED = 'Thread-started' as IdOf;
let prompts: ReturnType<typeof fakePrompts>;
let scope: EffectScope;
const open = ref<IdOf>();

/** A chat with an agent, in the thread that is open, or in a new one while none is */
const chat = () =>
  scope.run(() =>
    useSaying(
      () => open.value,
      () => ({ agent: 'codex', mode: 'plan' }),
    ),
  )!;
/** What reached the agents: where, and what */
const said = () => ask.mock.calls.map(([, , { threadId, text }]) => [threadId, text]);

beforeEach(() => {
  open.value = undefined;
  prompts = fakePrompts();
  startFeTestRuntime({ prompts });
  scope = effectScope();
  ask.mockReset().mockImplementation(async (_feature, _name, { threadId }) => ({
    ok: true,
    value: { threadId: threadId ?? STARTED, messageId: 'Message-1', started: !threadId },
  }));
  show.mockReset();
  tell.mockReset();
});
afterEach(() => {
  scope.stop();
  stopFeTestRuntime();
});

it('starts one thread with the first message and says the second in it, though that one had less to wait for', async () => {
  const { say } = chat();
  let uploaded!: (references: MessageReferences) => void;
  const first = say({ text: 'With a picture', references: new Promise((resolve) => (uploaded = resolve)) });
  const second = say({ text: 'And this' });
  await Promise.resolve();
  expect(ask).not.toHaveBeenCalled();

  const references = { images: [] } as MessageReferences;
  uploaded(references);
  expect(await Promise.all([first, second])).toEqual([true, true]);
  expect(said()).toEqual([
    [undefined, 'With a picture'],
    [STARTED, 'And this'],
  ]);
  expect(ask.mock.calls[0]).toEqual(['agents', 'send', { agent: 'codex', mode: 'plan', text: 'With a picture', references }]);
  expect(show).toHaveBeenCalledExactlyOnceWith('threads', { type: 'OPEN_THREAD_CHAT', threadId: STARTED });
});

it('says it in the thread that was open as it was written', async () => {
  const { say } = chat();
  open.value = 'Thread-1' as IdOf;
  const first = say({ text: 'Here' });
  open.value = 'Thread-2' as IdOf;
  await Promise.all([first, say({ text: 'There' })]);
  expect(said()).toEqual([
    ['Thread-1', 'Here'],
    ['Thread-2', 'There'],
  ]);
});

it('starts another thread for what is said once the chat was started anew', async () => {
  const { say, startAnew } = chat();
  const first = say({ text: 'One' });
  startAnew();
  await Promise.all([first, say({ text: 'Two' })]);
  expect(said()).toEqual([
    [undefined, 'One'],
    [undefined, 'Two'],
  ]);
});

it('tells why something was not said, answers so, and goes on with what comes after it', async () => {
  const { say } = chat();
  ask.mockResolvedValueOnce({ ok: false, failure: { kind: 'no-agent', message: 'There is no such agent' } });
  const refused = say({ text: 'One' });
  const notUploaded = say({ text: 'Two', references: Promise.reject(new Error('The picture is gone')) });
  const third = say({ text: 'Three' });
  expect(await Promise.all([refused, notUploaded, third])).toEqual([false, false, true]);
  // Each as soon as it is known
  expect(prompts.notices.map(({ title, text }) => `${title}: ${text}`).toSorted()).toEqual([
    "Couldn't send the message: The picture is gone",
    "Couldn't send the message: There is no such agent",
  ]);
  expect(said()).toEqual([
    [undefined, 'One'],
    [undefined, 'Three'],
  ]);
});

it('takes a message that is said again away once it was taken, and leaves it where it was refused', async () => {
  const { sayAgain } = chat();
  open.value = 'Thread-1' as IdOf;
  const references = { images: [{ url: 'apack://tides.png', name: 'tides.png' }] };
  const cancelled = { id: 'Message-9', text: 'Look at the tides', status: 'cancelled', references } as unknown as ShownMessage;

  ask.mockResolvedValueOnce({ ok: false, failure: { kind: 'no-agent', message: 'There is no such agent' } });
  await sayAgain(cancelled);
  expect(prompts.notices).toMatchObject([{ title: "Couldn't send the message", text: 'There is no such agent' }]);
  expect(tell).not.toHaveBeenCalled();

  // Pressed twice, it is said once
  await Promise.all([sayAgain(cancelled), sayAgain(cancelled)]);
  expect(ask.mock.calls.slice(1)).toEqual([['agents', 'send', { threadId: 'Thread-1', text: 'Look at the tides', references }]]);
  expect(tell).toHaveBeenCalledExactlyOnceWith('threads', { type: 'DELETE_MESSAGE', messageId: 'Message-9' });
});

it('gives a slash command by its name', async () => {
  const { say } = chat();
  open.value = 'Thread-1' as IdOf;
  await say({ text: 'opus', command: 'model' });
  expect(ask).toHaveBeenCalledExactlyOnceWith('agents', 'slash', {
    threadId: 'Thread-1',
    name: 'model',
    text: 'opus',
    references: undefined,
  });
});
