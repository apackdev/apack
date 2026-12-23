// @vitest-environment jsdom
// What a pack's components go through, by the names of its features: `#generated/fe`.
import { afterEach, beforeEach, describe, expect, expectTypeOf, it } from 'vitest';
import { effectScope, type EffectScope } from 'vue';
import type { IdOf } from '../../src/define/index.ts';
import type { Message } from '../../src/events/index.ts';
import type { FeatureRef } from '../../src/ids/index.ts';
import type { ViewRequest } from '../../src/framework/views.ts';
import { fakeSettings } from '../../src/testing/fake-settings.ts';
import { startFeTestRuntime } from '../../src/testing/fe-runtime.ts';
import { openSurface, useAppSettings, useFeature, usePackSettings, useSettings, useState } from '../generated/mini/src/__generated__/fe.ts';

let watched: ViewRequest[];
let asked: Message[];
let opened: unknown[];
let settings: ReturnType<typeof fakeSettings>;
let scope: EffectScope;
let stop: () => void;

beforeEach(() => {
  [watched, asked, opened] = [[], [], []];
  settings = fakeSettings({
    app: { projects: ['one'] },
    features: { ['mini/notes' as FeatureRef]: { recentLimit: 5, sort: 'visited', chat: { quick: true, modes: [] } } },
    packs: { mini: { assistant: { name: 'Ada' } } },
  });
  stop = startFeTestRuntime({
    settings,
    stateSystem: { read: () => undefined, subscribe: () => () => {}, send: (_to: unknown, event: unknown) => opened.push(event) } as never,
    client: {
      send: (message) => asked.push(message),
      watchView: (request) => {
        watched.push(request);
        return () => {};
      },
    },
  });
  scope = effectScope();
});
afterEach(() => {
  scope.stop();
  stop();
});

const memo = 'Memo-1' as IdOf<'Memo'>;

it("reaches the pack's own features under its name", () => {
  scope.run(() => {
    const { view, run } = useFeature('memos');
    view.byId({ id: memo });
    void run.add({ label: 'x' });
  });
  expect(watched).toEqual([{ ref: 'mini/memos', view: 'byId', args: { id: memo } }]);
  expect(asked).toMatchObject([{ to: 'mini/memos', event: { type: 'add', label: 'x' } }]);
});

it("follows and changes a feature's settings, a group's and the app's", async () => {
  const [notes, assistant, app] = scope.run(() => [useSettings('notes'), usePackSettings('assistant'), useAppSettings()] as const)!;
  expect(notes.value.value?.recentLimit).toBe(5);
  await notes.set({ path: ['recentLimit'], value: 7 });
  expect(notes.value.value?.recentLimit).toBe(7);
  expect(assistant.value.value?.name).toBe('Ada');
  expect(app.value.value).toMatchObject({ projects: ['one'] });
});

it('opens a surface by its name, and hands it an event', () => {
  openSurface('notes', { type: 'TAB.OPEN', tab: 'x' });
  openSurface('host/settings');
  expect(opened).toEqual([
    { type: 'OPEN_SURFACE', surface: 'mini/notes', events: [{ type: 'TAB.OPEN', tab: 'x' }] },
    { type: 'OPEN_SURFACE', surface: 'host/settings', events: [] },
  ]);
});

describe('types', () => {
  it('knows what each feature shows, does and holds', () => {
    const right = () => {
      const { view, run, settings } = useFeature('memos');
      expectTypeOf(view.all().data?.[0]?.label).toEqualTypeOf<string | undefined>();
      view.byId(() => undefined);
      void run.change({ id: memo, changes: { schema: null } });
      expectTypeOf(settings.sort).toEqualTypeOf<'label' | 'category'>();
      void useFeature('notes').run.count();
      const { state, send } = useState('notes');
      expectTypeOf(state.value.data.open).toEqualTypeOf<string | null>();
      send({ type: 'TAB.OPEN', tab: 'x' });
      openSurface('memos');
    };
    expect(right).toBeTypeOf('function');
  });

  it('refuses what the pack does not have', () => {
    const wrong = () => {
      const { view, run, settings } = useFeature('memos');
      // @ts-expect-error no such feature
      useFeature('memo');
      // @ts-expect-error no such view
      view.al();
      // @ts-expect-error a view's arguments are its own
      view.byId({ di: memo });
      // @ts-expect-error no such command
      run.ad({ label: 'x' });
      // @ts-expect-error a missing argument
      run.add({});
      // @ts-expect-error no such setting
      void settings.sorted;
      // @ts-expect-error a wrong value
      void useSettings('notes').set({ path: ['recentLimit'], value: 'many' });
      // @ts-expect-error no surface of that name
      openSurface('note');
      // @ts-expect-error an event the surface doesn't take
      openSurface('notes', { type: 'TAB.CLOSE' });
      // @ts-expect-error a surface with no machine of the pack's own
      useState('memos');
      // @ts-expect-error an event the machine doesn't take
      useState('notes').send({ type: 'TAB.CLOSE' });
    };
    expect(wrong).toBeTypeOf('function');
  });
});
