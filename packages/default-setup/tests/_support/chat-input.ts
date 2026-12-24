// The field a message is written in, in a window of its own.
import { system } from '@apackdev/state';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import type { PageCommand } from '#features/pages/views.ts';
import ChatInput from '#features/threads/fe/chat/input.vue';
import threadsState from '#features/threads/fe/state.ts';
import { provide } from '#generated/fe.ts';
import { mount, unmountAll } from './page.ts';

const SHELL = {
  at: 'running.connected',
  data: { surfaceIds: [], activeSurfaceId: '', surfaceVisibility: {}, panelSizes: {} },
};

let sys: ReturnType<typeof system>;

/** Draws the field. `pages` are the slash commands the user wrote */
export async function openChatInput(given: Record<string, unknown> = {}, pages: readonly PageCommand[] = []): Promise<void> {
  // What a browser has and jsdom does not
  const observer = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  vi.stubGlobal('ResizeObserver', observer);
  vi.stubGlobal('IntersectionObserver', observer);
  Element.prototype.scrollIntoView = () => {};
  Object.assign(Range.prototype, { getClientRects: () => [], getBoundingClientRect: () => new DOMRect() });
  localStorage.clear();
  startFeTestRuntime({
    settings: fakeSettings(),
    stateSystem: { read: () => SHELL, subscribe: () => () => {}, send() {} } as never,
    client: {
      watchView: (_request, observe) => {
        observe({ ok: true, commit: 1, value: pages });
        return () => {};
      },
    },
  });
  sys = system({ side: 'window' });
  sys.start('default-setup/threads', threadsState);
  const props = reactive({
    currentThread: null,
    currentMode: 'Chat',
    modes: [{ id: 'chat', name: 'Chat' }],
    isBusy: false,
    saveQuickPrompts: vi.fn(),
    ...given,
  });
  await mount(ChatInput, props, (app) => provide(app, sys));
  await nextTick();
}

export function closeChatInput(): void {
  unmountAll();
  sys.stop();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
}
