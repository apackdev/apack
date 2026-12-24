// The field a message is written in, in a window of its own.
import { system } from '@apackdev/state';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import type { AgentInfo } from '#features/agents/be/views.ts';
import type { PageCommand } from '#features/pages/views.ts';
import ChatInput from '#features/threads/fe/chat/input.vue';
import threadsState from '#features/threads/fe/state.ts';
import { provide } from '#generated/fe.ts';
import { ref } from '#generated/ref.ts';
import { mount, unmountAll } from './page.ts';

const SHELL = {
  at: 'running.connected',
  data: { surfaceIds: [], activeSurfaceId: '', surfaceVisibility: {}, panelSizes: {} },
};

/** The agent a message goes to, with one command of its own */
const AGENT: AgentInfo = {
  id: 'claude-code',
  name: 'Claude Code',
  settings: { type: 'object', properties: {} },
  commands: [{ name: 'goal', description: 'Work until it is reached', usage: '<goal>' }],
  install: '',
  signIn: '',
};

let sys: ReturnType<typeof system>;

/** Stands in for what the text field asks of a browser and jsdom does not have */
export function standInForLayout(): void {
  const observer = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  vi.stubGlobal('ResizeObserver', observer);
  vi.stubGlobal('IntersectionObserver', observer);
  Element.prototype.scrollIntoView = () => {};
  Object.assign(Range.prototype, { getClientRects: () => [], getBoundingClientRect: () => new DOMRect() });
}

/** Draws the field. `pages` are the slash commands the user wrote */
export async function openChatInput(given: Record<string, unknown> = {}, pages: readonly PageCommand[] = []): Promise<void> {
  standInForLayout();
  localStorage.clear();
  const views = new Map<string, unknown>([
    [`${ref('agents')} agents`, [AGENT]],
    [`${ref('pages')} commands`, pages],
  ]);
  startFeTestRuntime({
    settings: fakeSettings(),
    stateSystem: { read: () => SHELL, subscribe: () => () => {}, send() {} } as never,
    client: {
      watchView: ({ ref: feature, view }, observe) => {
        const value = views.get(`${feature} ${view}`);
        if (value !== undefined) observe({ ok: true, commit: 1, value });
        return () => {};
      },
    },
  });
  sys = system({ side: 'window' });
  sys.start('default-setup/threads', threadsState);
  const props = reactive({
    messages: [],
    agent: AGENT.id,
    plan: false,
    isWorking: false,
    canStop: false,
    quickPromptsAt: null,
    isDictating: false,
    say: vi.fn(async () => true),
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
