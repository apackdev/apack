// @vitest-environment jsdom
// A feature in a component: its views follow what they are asked with, its commands answer how they ended, and its
// settings and its commands' keys are the ones in effect.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, reactive, ref, watchEffect, type EffectScope } from 'vue';
import { state, system } from '@apackdev/state';
import { bool, defineFeature, optional, text, type CommandScope } from '../../src/define/index.ts';
import type { Message } from '../../src/events/index.ts';
import type { ViewRequest, ViewUpdate } from '../../src/framework/views.ts';
import { useFeature } from '../../src/fe/feature.ts';
import { startFeTestRuntime } from '../../src/testing/fe-runtime.ts';
import type { Shortcut } from '../../src/utils/shortcut.ts';
import { fakeSettings } from '../../src/testing/fake-settings.ts';

const notes = defineFeature({
  description: 'Notes',
  settings: { greeting: text({ default: 'Hello' }), folder: optional(text()), loud: bool({ default: false }) },
  views: { all: () => ['a'], byId: ({ id }: { id: string }) => id },
  commands: {
    rename: ({ title }: { id: string; title: string; tags?: string[] }, { refuse }: CommandScope<'taken'>) => {
      if (title === 'taken') throw refuse('taken', 'That title is taken');
      return title;
    },
    count: () => 1,
  },
  surface: {
    label: 'Notes',
    icon: 'Notebook',
    page: './page.vue',
    palette: [
      { id: 'new', title: 'New note', shortcut: 'cmd+n', event: { type: 'NEW' } },
      { id: 'export', title: 'Export every note', event: { type: 'EXPORT' } },
    ],
  },
});

type Keys = { key: string; shortcut?: Shortcut }[];
/** What a component reads of the shell here */
const shell = state<{ data: { windowCommands: Keys } }, { type: 'KEYS'; commands: Keys }>()({
  data: { windowCommands: [{ key: 'pack/notes/new', shortcut: 'cmd+n' }, { key: 'pack/notes/export' }] },
  on: { KEYS: ({ commands }) => ({ data: { windowCommands: commands as Keys } }) },
});

let watched: Array<{ request: ViewRequest; deliver: (update: ViewUpdate) => void; open: boolean }>;
let sent: Message[];
let settings: ReturnType<typeof fakeSettings>;
let window: ReturnType<typeof system>;
let scope: EffectScope;
let stop: () => void;

beforeEach(() => {
  watched = [];
  sent = [];
  settings = fakeSettings({ features: { 'pack/notes': { greeting: 'Hi', folder: '/tmp', loud: false } } });
  window = system({ side: 'window' });
  stop = startFeTestRuntime({
    settings,
    stateSystem: window,
    client: {
      send: (message) => sent.push(message),
      watchView: (request, deliver) => {
        const subscription = { request, deliver, open: true };
        watched.push(subscription);
        return () => {
          subscription.open = false;
        };
      },
    },
  });
  scope = effectScope();
});
afterEach(() => {
  scope.stop();
  stop();
  window.stop();
});

const feature = () => scope.run(() => useFeature<typeof notes>('pack/notes'))!;

describe('view', () => {
  it('follows a view of the feature by name, asked with nothing, with data or with what a function answers now', async () => {
    const { view } = feature();
    const id = ref('');
    const [all, , open] = scope.run(() => [view.all(), view.byId({ id: 'n-1' }), view.byId(() => id.value !== '' && { id: id.value })])!;
    expect(watched.map(({ request }) => request)).toEqual([
      { ref: 'pack/notes', view: 'all' },
      { ref: 'pack/notes', view: 'byId', args: { id: 'n-1' } },
    ]);
    watched[0]!.deliver({ ok: true, value: ['a', 'b'], commit: 1 });
    expect(all.data).toEqual(['a', 'b']);
    expect(open.status, 'nothing is asked while there is nothing to ask with').toBe('idle');

    id.value = 'n-2';
    await nextTick();
    expect(watched[2]!.request).toEqual({ ref: 'pack/notes', view: 'byId', args: { id: 'n-2' } });
  });
});

describe('run', () => {
  /** Answers the ask the window sent last, as the backend does */
  const asked = () => sent.at(-1)!;

  it('asks the feature by name, with plain data', () => {
    const { run } = feature();
    const form = reactive({ id: 'n-1', title: 'New', tags: ['a'] });
    void run.rename({ ...form, tags: form.tags });
    expect(asked()).toMatchObject({ to: 'pack/notes', event: { type: 'rename', id: 'n-1', title: 'New', tags: ['a'] } });
    // A window's port copies what it is given, and refuses a proxy
    expect(() => structuredClone(asked().event)).not.toThrow();
    void run.count();
    expect(asked().event).toEqual({ type: 'count' });
  });
});

describe('settings', () => {
  it('are the ones in effect, by name, and change where they are used', async () => {
    const own = feature().settings;
    const seen = vi.fn();
    scope.run(() => watchEffect(() => seen(own.greeting, own.folder)));
    expect(seen).toHaveBeenLastCalledWith('Hi', '/tmp');

    settings.set({ features: { 'pack/notes': { greeting: 'Hey', loud: true } } });
    await nextTick();
    expect(seen).toHaveBeenLastCalledWith('Hey', undefined);
    expect({ ...own }).toEqual({ greeting: 'Hey', loud: true });
  });

  it('stay as they were while a window that lost its connection has none', () => {
    const own = feature().settings;
    expect(own.greeting).toBe('Hi');
    settings.set({ features: {} });
    expect(own.greeting).toBe('Hi');
  });
});

describe('shortcuts', () => {
  it('are the keys its commands have now, and change where they are shown', async () => {
    const running = window.start('host/application', shell);
    const shortcuts = scope.run(() => useFeature<typeof notes>('pack/notes').shortcuts)!;
    const shown = vi.fn();
    scope.run(() => watchEffect(() => shown(shortcuts.new, shortcuts.export)));
    expect(shown).toHaveBeenLastCalledWith('cmd+n', undefined);

    window.send(running, {
      type: 'KEYS',
      commands: [
        { key: 'other/notes/new', shortcut: 'cmd+n' },
        { key: 'pack/notes/new', shortcut: 'cmd+shift+n' },
        { key: 'pack/notes/export', shortcut: 'cmd+e' },
      ],
    });
    await nextTick();
    expect(shown).toHaveBeenLastCalledWith('cmd+shift+n', 'cmd+e');
  });

  it('are none where no shell runs, as in a component drawn alone', () => {
    expect(scope.run(() => useFeature<typeof notes>('pack/notes').shortcuts.new)).toBeUndefined();
  });
});

it('says where a bare name belongs, when there is no page to say which pack it is of', () => {
  expect(() => scope.run(() => useFeature<typeof notes>('notes'))).toThrow('"<packId>/notes"');
});
