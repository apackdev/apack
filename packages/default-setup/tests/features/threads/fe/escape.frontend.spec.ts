// Escape pauses the agent only when nothing nearer had a use for it: a text it was pressed in, or whatever is open
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { system } from '@apackdev/state';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import ChatInput from '#features/threads/fe/chat/input.vue';
import threadsState from '#features/threads/fe/state.ts';
import { bindSettings } from '#generated/settings-fe.ts';
import { provide } from '#generated/state-fe.ts';
import { button, mount, press, unmountAll } from '../../../_support/page.ts';

const SHELL = {
  at: 'running.connected',
  data: { surfaceIds: [], activeSurfaceId: '', surfaceVisibility: {}, commands: [], panelSizes: {} },
};

let sys: ReturnType<typeof system>;
let settings: ReturnType<typeof bindSettings>;
let paused: number;

beforeEach(async () => {
  // What a browser has and jsdom does not
  const observer = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  vi.stubGlobal('ResizeObserver', observer);
  vi.stubGlobal('IntersectionObserver', observer);
  Element.prototype.scrollIntoView = () => {};
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  startFeTestRuntime({ stateSystem: { read: () => SHELL, subscribe: () => () => {}, send() {} } as never });
  settings = bindSettings(fakeSettings());
  settings.activate();
  sys = system({ side: 'window' });
  sys.start('default-setup/threads', threadsState);
  paused = 0;
  const props = reactive({
    currentThread: null,
    currentMode: 'Chat',
    modes: [{ id: 'chat', name: 'Chat' }],
    isBusy: true,
    saveQuickPrompts: vi.fn(),
    onPause: () => {
      paused += 1;
    },
  });
  await mount(ChatInput, props, (app) => provide(app, sys));
  await nextTick();
});

afterEach(() => {
  unmountAll();
  sys.stop();
  settings.dispose();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
});

it('pauses once from any control, however long the key is held', async () => {
  button('Pause').focus();
  await press('Escape');
  await press('Escape', { repeat: true });
  expect(paused).toBe(1);
});

it('leaves a text field to its own Escape, wherever in the window it is', async () => {
  const field = document.body.appendChild(document.createElement('input'));
  field.focus();
  await press('Escape');
  expect(paused).toBe(0);
});

it("pauses from the message on the second press, the first being the text's own", async () => {
  document.querySelector<HTMLElement>('.ProseMirror')!.focus();
  await press('Escape');
  expect(paused).toBe(0);
  await press('Escape');
  expect(paused).toBe(1);
});

it('closes an open menu on one press and pauses on the next', async () => {
  button('More actions').focus();
  await press('Enter');
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
  await press('Escape');
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
  expect(paused).toBe(0);
  button('More actions').focus();
  await press('Escape');
  expect(paused).toBe(1);
});

it('leaves alone a press that something else in the window used, whichever hears it first', async () => {
  const used = (event: KeyboardEvent) => event.preventDefault();
  window.addEventListener('keydown', used);
  button('Pause').focus();
  await press('Escape');
  window.removeEventListener('keydown', used);
  expect(paused).toBe(0);
});

it('leaves alone a press that something else in the window stopped, and the next key with it', async () => {
  const stopped = (event: KeyboardEvent) => event.stopImmediatePropagation();
  window.addEventListener('keydown', stopped);
  button('Pause').focus();
  await press('Escape');
  window.removeEventListener('keydown', stopped);
  await press('a');
  expect(paused).toBe(0);
});
