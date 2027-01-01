// What the chat does by keys, whatever in the window has the focus. The threads used last and the tabs, which have keys too,
// are held beside the rest of what they do (`recent-threads`, `thread-tabs`), and that a key is heard in the middle of a
// message in the app: tests/e2e/ui/chat-bar.spec.ts
import { leaveNothing, openThreads, storedAs, thread } from '../../../_support/threads-window.ts';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import { settles } from '@apackdev/sdk/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import Chat from '#features/threads/fe/chat/chat.vue';
import ThreadTabs from '#features/threads/fe/components/ThreadTabs.vue';
import { addSession, addTurn, sessionsOf, turnsOf } from '#features/agents/be/repository.ts';
import { chatCommands, threadQueries } from '#features/threads/be/repository/index.ts';
import { transact, update } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
import { button, press } from '../../../_support/page.ts';

afterEach(() => {
  leaveNothing();
  vi.unstubAllGlobals();
});

type Speech = NonNullable<Window['electronAPI']>['speechRecognition'];

/** The chat, in a window with one thread */
async function openChat() {
  // What a browser has and jsdom does not
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const id = thread('Release');
  const { shell, send, prompts } = await openThreads(Chat);
  await settles(() => button('Release, open artifacts'));
  return {
    id,
    send,
    /** What the user was told in a notice */
    told: () => prompts.notices.map(({ title, text }) => `${title}: ${text}`),
    canvas: () => shell.read()!.data.panelSizes.canvasHeight,
    async giveCanvas(size: number) {
      shell.stateSystem.send({ ref: 'host/application' }, { type: 'RESIZE_PANEL', panel: 'canvas', size });
      await nextTick();
    },
  };
}

const isThere = (selector: string) => document.querySelector(selector) !== null;
/** What stands beside the chat */
const beside = () => [
  ...(isThere('section[aria-label="Threads"]') ? ['threads'] : []),
  ...(isThere('nav[aria-label="Artifacts"]') ? ['artifacts'] : []),
];
const stands = (expected: string[]) => settles(() => expect(beside()).toEqual(expected));
/** Shows what was made in the thread, as a right click on the button of the threads does */
const showArtifacts = () => button('Thread sidebar').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

describe('the threads beside the chat', () => {
  it('are shown and taken away by the keys that their buttons name', async () => {
    await openChat();
    expect(beside()).toEqual([]);
    expect(await press('e', { ctrlKey: true })).toBe(true);
    await stands(['threads']);
    for (const name of ['Thread sidebar', 'Hide sidebar']) expect(button(name).getAttribute('aria-keyshortcuts'), name).toBe('Control+E');
    await press('e', { ctrlKey: true });
    await stands([]);
  });

  it('come once what was made in the thread was taken away, which the same keys do', async () => {
    const { id } = await openChat();
    chatCommands.createArtifact({ threadId: id, artifactType: 'text', title: 'Plan', content: 'Ship it' });
    showArtifacts();
    await stands(['artifacts']);
    await press('e', { ctrlKey: true });
    await stands([]);
    await press('e', { ctrlKey: true });
    await stands(['threads']);
  });

  it('are given room where the canvas left none, and go when it takes it again', async () => {
    const { canvas, giveCanvas } = await openChat();
    await giveCanvas(95);
    await press('e', { ctrlKey: true });
    await stands(['threads']);
    expect(canvas()).toBe(50);
    await giveCanvas(95);
    await stands([]);
    expect(canvas()).toBe(95);
  });
});

it('shows what was made in a thread for as long as that thread is open', async () => {
  const { id, send } = await openChat();
  chatCommands.createArtifact({ threadId: id, artifactType: 'text', title: 'Plan', content: 'Ship it' });
  showArtifacts();
  await stands(['artifacts']);
  send({ type: 'OPEN_THREAD_CHAT', threadId: thread('Other') });
  await stands([]);
});

it('opens the quick prompts where the pointer is, and closes them by the same keys', async () => {
  await openChat();
  window.dispatchEvent(new MouseEvent('mousemove', { clientX: 120, clientY: 80 }));
  const isOpen = () => isThere('[role="dialog"][aria-label="Quick prompts"]');
  const place = () =>
    document.querySelector<HTMLElement>('[data-reka-popper-content-wrapper]')!.style.transform.match(/-?\d+/g)!.map(Number);
  expect(await press('d', { ctrlKey: true })).toBe(true);
  await settles(() => expect(isOpen()).toBe(true));
  // Over the pointer or under it
  await settles(() => expect([place()[0], Math.abs(place()[1]! - 80)]).toEqual([120, 6]));
  await press('d', { ctrlKey: true });
  await settles(() => expect(isOpen()).toBe(false));
  expect(button('Quick prompts').getAttribute('aria-keyshortcuts')).toBe('Control+D');
});

describe('dictating', () => {
  /** The system's recogniser, which says what `tell` is given */
  function recogniser() {
    const asked: string[] = [];
    let tell: Parameters<Speech['onEvent']>[0] = () => {};
    const speechRecognition: Speech = {
      isAvailable: async () => ({ available: true }),
      start: async () => void asked.push('start'),
      stop: async () => void asked.push('stop'),
      onEvent: (listener) => {
        tell = listener;
        return () => {};
      },
    };
    vi.stubGlobal('electronAPI', { speechRecognition });
    return { asked, tell: (event: Parameters<typeof tell>[0]) => tell(event) };
  }
  const hold = () => press('r', { ctrlKey: true, code: 'KeyR' });
  const letGo = async (key: { key: string; code: string; ctrlKey?: boolean } = { key: 'r', code: 'KeyR', ctrlKey: true }) => {
    window.dispatchEvent(new KeyboardEvent('keyup', key));
    await nextTick();
  };
  const written = () => document.querySelector('.ProseMirror')!.textContent;

  it('goes on for as long as its keys are held, and writes what it heard into the message', async () => {
    const { asked, tell } = recogniser();
    await openChat();
    await settles(() => button('Voice input'));
    expect(button('Voice input').getAttribute('aria-keyshortcuts')).toBe('Control+R');
    expect(await hold()).toBe(true);
    await settles(() => expect(asked).toEqual(['start']));
    tell({ event: 'started' });
    await settles(() => button('Stop voice input'));
    await press('r', { ctrlKey: true, code: 'KeyR', repeat: true });
    expect(asked).toEqual(['start']);

    await letGo();
    await settles(() => expect(asked).toEqual(['start', 'stop']));
    tell({ event: 'final', text: 'Ship it' });
    tell({ event: 'stopped' });
    await settles(() => button('Voice input'));
    expect(written()).toBe('Ship it. ');
  });

  it('ends too where the keys are let go of before it listens', async () => {
    const { asked, tell } = recogniser();
    await openChat();
    await settles(() => button('Voice input'));
    await hold();
    await settles(() => expect(asked).toEqual(['start']));
    await letGo();
    await settles(() => expect(asked).toEqual(['start', 'stop']));

    tell({ event: 'stopped' });
    await hold();
    await settles(() => expect(asked).toEqual(['start', 'stop', 'start']));
  });

  it('that its button began goes on as its keys are pressed, and ends with the button or whatever key is let go of', async () => {
    const { asked, tell } = recogniser();
    await openChat();
    const listen = async () => {
      (await settles(() => button('Voice input'))).click();
      tell({ event: 'started' });
      return settles(() => button('Stop voice input'));
    };
    (await listen()).click();
    expect(asked).toEqual(['start', 'stop']);

    for (const key of [undefined, { key: 'a', code: 'KeyA' }]) {
      tell({ event: 'stopped' });
      asked.length = 0;
      await listen();
      if (!key) await hold();
      expect(asked).toEqual(['start']);
      await letGo(key);
      expect(asked).toEqual(['start', 'stop']);
    }
  });

  it('begins anew after the system ended it, for want of words or for another window', async () => {
    const { asked, tell } = recogniser();
    await openChat();
    for (const ending of [{ event: 'error', code: 'recognition_error', message: 'No speech detected' }, { event: 'stopped' }] as const) {
      (await settles(() => button('Voice input'))).click();
      tell({ event: 'started' });
      await settles(() => expect(isThere('[aria-label="Voice input"]')).toBe(false));
      tell(ending);
    }
    (await settles(() => button('Voice input'))).click();
    expect(asked).toEqual(['start', 'start', 'start']);
  });

  it('says why it could not begin or ended by itself, and nothing where the user ended it', async () => {
    const { tell } = recogniser();
    const { told } = await openChat();
    const listen = async () => {
      (await settles(() => button('Voice input'))).click();
      tell({ event: 'started' });
      return settles(() => button('Stop voice input'));
    };
    const nothingSaid = { event: 'error', code: 'recognition_error', message: 'No speech detected' } as const;

    (await settles(() => button('Voice input'))).click();
    tell({ event: 'error', code: 'spawn_failed', message: 'apack may not use the microphone' });
    await listen();
    tell(nothingSaid);
    const expected = ["Couldn't start voice input: apack may not use the microphone", 'Voice input stopped: No speech detected'];
    expect(told()).toEqual(expected);

    (await listen()).click();
    tell(nothingSaid);
    expect(told()).toEqual(expected);
  });

  it('ends after the minutes that the settings give it, with its keys still held', async () => {
    const { asked, tell } = recogniser();
    await openChat();
    await settles(() => button('Voice input'));
    await hold();
    await settles(() => expect(asked).toEqual(['start']));
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      tell({ event: 'started' });
      vi.advanceTimersByTime(3 * 60_000 - 1);
      expect(asked).toEqual(['start']);
      vi.advanceTimersByTime(1);
      expect(asked).toEqual(['start', 'stop']);
    } finally {
      vi.useRealTimers();
    }
  });
});

it.each(['new', 'clear'])('starts another chat with /%s, with the agent and in the folder of the one that is open', async (name) => {
  // Another agent than new threads are with
  settingsOf('agents').set({ path: ['defaultAgent'], value: 'claude-code' });
  const { id } = await openChat();
  const folder = await mkdtemp(join(tmpdir(), 'chat-'));
  transact(() => {
    addSession({ thread: id, provider: 'codex', cwd: folder });
    update(id, { agent: 'codex' });
  });
  await settles(() => button('Codex'));
  const { editor } = document.querySelector<TiptapEditorHTMLElement>('.ProseMirror')!;
  editor!.view.focus();
  editor!.commands.setContent(`/${name} Look at the ${name} tides`);
  await press('Enter');
  await settles(() => expect(isThere('[aria-label="Release, open artifacts"]')).toBe(false));
  expect(editor!.getText()).toBe(`Look at the ${name} tides`);
  button('Codex');

  await press('Enter');
  const started = await settles(() => storedAs(`Look at the ${name} tides`));
  expect(started.agent).toBe('codex');
  expect(sessionsOf(started.id)).toMatchObject([{ provider: 'codex', cwd: folder }]);
  expect(threadQueries.messages(id)).toEqual([]);
  // Nothing of it goes on in the folder: this test run has no Codex
  await settles(() => expect(turnsOf(started.id)).toMatchObject([{ state: 'failed' }]));
  await rm(folder, { recursive: true });
});

it.each([
  ['is to ask for one with the first message', false],
  ['waits to be told one', true],
])('starts a chat with /new that asks for its folder, where the one that is open %s', async (_, isWaiting) => {
  const open = await mkdtemp(join(tmpdir(), 'chat-'));
  settingsOf('code').set({ path: ['defaultBaseDirectory'], value: open });
  const { id } = await openChat();
  transact(() => {
    const session = addSession({ thread: id, provider: 'codex', ...(!isWaiting && { asksFolder: true }) });
    update(id, { agent: 'codex', ...(isWaiting && { turn: addTurn({ thread: id, session, state: 'waiting', requests: [] }) }) });
  });
  await settles(() => button('Codex'));
  const { editor } = document.querySelector<TiptapEditorHTMLElement>('.ProseMirror')!;
  editor!.view.focus();
  editor!.commands.setContent('/new Look at the tides');
  await press('Enter');
  await settles(() => expect(editor!.getText()).toBe('Look at the tides'));
  await press('Enter');
  const started = await settles(() => storedAs('Look at the tides'));
  expect(turnsOf(started.id)).toMatchObject([{ state: 'waiting' }]);
  expect(sessionsOf(started.id)).toMatchObject([{ provider: 'codex' }]);
  expect(sessionsOf(started.id)[0].cwd).toBeUndefined();
  await rm(open, { recursive: true });
});

it('shows the person around when they ask for it in the search', async () => {
  const open = vi.fn(async () => {});
  vi.stubGlobal('electronAPI', { tour: { open } });
  const { send } = await openChat();
  send({ type: 'TAKE_TOUR' });
  expect(open).toHaveBeenCalledOnce();
});

it('leaves its keys alone in a popout, which draws no chat', async () => {
  thread('Release');
  await openThreads(ThreadTabs, {}, {}, false);
  for (const key of ['e', 'd', 'r', ' ', 'w']) expect(await press(key, { ctrlKey: true }), key).toBe(false);
});
