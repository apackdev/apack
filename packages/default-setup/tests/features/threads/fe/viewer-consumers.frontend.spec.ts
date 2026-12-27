import { afterEach, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { system } from '@apackdev/state';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import type { CatalogPack, FeatureManifest } from '@apackdev/sdk/framework';
import Canvas from '#features/threads/fe/canvas/agent/canvas.vue';
import ChatMessage from '#features/threads/fe/chat/message.vue';
import threadsState from '#features/threads/fe/state.ts';
import { provide as providePackState } from '#generated/fe.ts';
import type { Message } from '#features/threads/entities.ts';
import ConversationViewer from '@apackdev/ui/components/tiptap/ConversationViewer';

let app: App | undefined;
let stateSys: ReturnType<typeof system> | undefined;
afterEach(() => {
  app?.unmount();
  app = undefined;
  stateSys?.stop();
  stateSys = undefined;
  document.body.replaceChildren();
  stopFeTestRuntime();
});

/** A pack with one artifact and one block, installed with this build */
const packWith = (build: string, more: Partial<FeatureManifest> = {}): CatalogPack => ({
  enabled: true,
  build,
  manifest: {
    id: 'external',
    name: 'External',
    version: '1.0.0',
    features: {
      cards: {
        description: 'Cards',
        artifacts: { card: { icon: 'Folder', fe: true } },
        blocks: { approval: { kind: 'input', fe: true } },
        ...more,
      },
    },
  },
});

/** A window that has that pack, over what these views answer */
function fixture(views: Record<string, unknown> = {}) {
  const state = { pack: packWith('one') };
  const artifacts = new Map<string, object>();
  const blocks = new Map<string, object>();
  const catalogListeners = new Set<() => void>();
  const bindingListeners = new Set<() => void>();
  startFeTestRuntime({
    settings: fakeSettings(),
    client: {
      watchView: ({ view }, observer) => {
        if (view in views) observer({ ok: true, value: views[view], commit: 1 });
        return () => {};
      },
    },
    catalog: {
      status: () => 'ready',
      packs: () => [state.pack],
      dslDefinitions: () => ({}),
      subscribe(listener) {
        catalogListeners.add(listener);
        return () => {
          catalogListeners.delete(listener);
        };
      },
    },
    packs: {
      artifactBindings: () => artifacts,
      blockBindings: () => blocks,
      textEditor: () => [],
      onChanged(listener: () => void) {
        bindingListeners.add(listener);
        return () => {
          bindingListeners.delete(listener);
        };
      },
    } as never,
  });
  const publish = (listeners = catalogListeners) => {
    for (const listener of listeners) listener();
  };
  const root = document.createElement('div');
  document.body.appendChild(root);
  return { state, artifacts, blocks, catalogListeners, bindingListeners, publish, root };
}

it('draws an artifact with the code of the build that is installed, and as the pack says of it without any', async () => {
  const card = { id: 'a', type: 'card', title: 'Saved card' };
  const f = fixture({ artifact: { ...card, content: 'Saved text' } });
  stateSys = system({ side: 'window' });
  stateSys.attach({
    tell: () => {},
    ask: () => () => {},
    follow: (_feature, view, _args, updated) => {
      if (view === 'artifacts') queueMicrotask(() => updated({ ok: true, value: [card] }));
      return { stop: () => {} };
    },
  });
  const threads = stateSys.start('default-setup/threads', threadsState);
  stateSys.send(threads, { type: 'OPEN_THREAD_CHAT', threadId: 'Thread-a' });
  app = createApp(Canvas, { inline: true });
  providePackState(app, stateSys);
  app.mount(f.root);
  await vi.waitFor(() => expect(f.root.textContent).toContain('Saved text'));
  expect(f.root.querySelector('.lucide-file-text')).not.toBeNull();
  const icon = { render: () => h('svg', { class: 'custom-icon' }) };
  const component = { render: () => h('div', { class: 'custom-viewer' }, 'Custom card') };
  f.artifacts.set('card', { packId: 'external', build: 'one', binding: { type: 'card', fe: { icon, component } } });
  f.publish(f.bindingListeners);
  await nextTick();
  expect(f.root.querySelector('.custom-viewer')).not.toBeNull();
  expect(f.root.querySelector('.custom-icon')).not.toBeNull();
  f.state.pack = packWith('two', { artifacts: { card: { icon: 'FileText', fe: true } } });
  f.publish();
  await nextTick();
  expect(f.root.querySelector('.custom-viewer')).toBeNull();
  expect(f.root.textContent).toContain('Saved text');
  expect(f.root.querySelector('.custom-icon')).toBeNull();
  expect(f.root.querySelector('.lucide-file-text')).not.toBeNull();
  app.unmount();
  app = undefined;
  expect(f.catalogListeners.size).toBe(0);
  expect(f.bindingListeners.size).toBe(0);
});

it('renders current block bindings inside conversation node views and drops disabled contributions', async () => {
  const f = fixture();
  const component = {
    props: ['disabled', 'response'],
    setup: (props: { disabled: boolean; response: { approved: boolean } }) => () =>
      h('div', { class: 'custom-input' }, `${props.disabled}:${props.response.approved}`),
  };
  const message: Message = {
    id: 'Message-block',
    entityType: 'Message',
    thread: 'Thread-1',
    place: 0,
    timestamp: 0,
    createdAt: 0,
    sender: 'assistant',
    text: 'Body',
    blocks: [{ id: 'Block-approval', type: 'approval', props: {} }],
    responseTimestamp: 1,
    blockResponse: { approved: true },
  };
  stateSys = system({ side: 'window' });
  stateSys.start('default-setup/threads', threadsState);
  app = createApp({
    render: () =>
      h(
        ConversationViewer,
        { messages: [message] },
        {
          default: ({ content }: { content: object }) => h(ChatMessage, { message, threadId: 'Thread-1' }, { default: () => h(content) }),
        },
      ),
  });
  providePackState(app, stateSys);
  app.mount(f.root);
  await vi.waitFor(() => expect(f.root.querySelector('[data-message-id="Message-block"]')).not.toBeNull());
  expect(f.root.querySelector('.custom-input')).toBeNull();
  f.blocks.set('approval', { packId: 'external', build: 'one', binding: { type: 'approval', kind: 'input', fe: { component } } });
  f.publish(f.bindingListeners);
  await nextTick();
  expect(f.root.querySelector('.custom-input')?.textContent).toBe('true:true');
  f.state.pack = { ...packWith('one'), enabled: false };
  f.publish();
  await nextTick();
  expect(f.root.querySelector('.custom-input')).toBeNull();
  app.unmount();
  app = undefined;
  expect(f.catalogListeners.size).toBe(0);
  expect(f.bindingListeners.size).toBe(0);
});

it('keeps a message body mounted when its aside is expanded and collapsed', async () => {
  const f = fixture();
  const message: Message = {
    id: 'Message-viewer',
    entityType: 'Message',
    thread: 'Thread-1',
    place: 0,
    timestamp: 0,
    createdAt: 0,
    sender: 'assistant',
    text: 'Body',
    autoHide: true,
    asideText: 'Summary',
  };
  app = createApp({
    render: () =>
      h(
        ChatMessage,
        { message, threadId: 'Thread-1' },
        {
          default: () => h('p', { 'data-body': '' }, 'Body'),
        },
      ),
  });
  app.mount(f.root);
  await nextTick();
  const body = f.root.querySelector('[data-body]')!;
  expect(body).not.toBeNull();
  const isHidden = () => body.closest('[style*="display: none"]') !== null;
  expect(isHidden()).toBe(true);
  f.root.querySelector<HTMLElement>('[aria-expanded="false"]')!.click();
  await nextTick();
  expect(isHidden()).toBe(false);
  f.root.querySelector<HTMLButtonElement>('[aria-label="Collapse"]')!.click();
  await nextTick();
  expect(isHidden()).toBe(true);
  expect(f.root.querySelector('[data-body]')).toBe(body);
});
