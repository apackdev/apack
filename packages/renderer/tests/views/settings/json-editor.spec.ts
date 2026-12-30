import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, readonly, shallowRef, type App } from 'vue';
import type { SettingsSnapshot, SettingsWriteResult } from '@apackdev/sdk';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing/fe';
import { HOST } from '@apackdev/host/fe';
import { surfaceDrafts } from '@apackdev/sdk/fe';
import type { JsonDefaults } from '@/views/settings/schema';

const { replaceAll, monaco } = vi.hoisted(() => ({
  replaceAll: vi.fn<() => Promise<SettingsWriteResult>>(async () => ({ status: 'saved' })),
  monaco: { json: { jsonDefaults: undefined as unknown } },
}));
vi.mock('@/runtime/settings', () => ({ useWindowSettingsSnapshot: () => readonly(snapshot), windowSettings: { replaceAll } }));
vi.mock('@apackdev/ui/monaco/load', () => ({ loadMonaco: async () => monaco }));
vi.mock('@apackdev/ui/design/CodeEditor', () => ({
  default: defineComponent({
    props: ['value'],
    emits: ['update:value', 'save'],
    setup(props, { emit, expose }) {
      expose({ editor: { getModel: () => ({ uri: { toString: () => 'inmemory://settings/test' } }) } });
      return () =>
        h('textarea', {
          value: props.value,
          onInput: (event: Event) => emit('update:value', (event.target as HTMLTextAreaElement).value),
          onKeydown: () => emit('save'),
        });
    },
  }),
}));
import SettingsJson from '@/views/settings/pages/SettingsJson.vue';

const group = {
  title: 'Assistant',
  schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false },
  defaults: { name: '' },
};
const snapshot = shallowRef<SettingsSnapshot>();
let app: App | undefined;
let options: JsonDefaults['diagnosticsOptions'];
beforeEach(() => {
  startFeTestRuntime();
  snapshot.value = {
    runId: 'editor-run',
    revision: 0,
    status: 'ready',
    catalog: {
      revision: 0,
      app: { title: 'App', schema: { type: 'object' }, defaults: {} },
      packs: { fixture: { assistant: group } },
      features: {},
    },
    values: {
      app: {
        appearance: 'dark',
        attention: { notifications: true, dockBadge: true },
        shortcuts: {},
        personal: { address: {} },
        projects: [],
      },
      packs: { fixture: { assistant: { name: '' } }, absent: { assistant: { name: 'Keep' } } },
      features: {},
    },
  };
  options = { validate: true, enableSchemaRequest: false, schemas: [] };
  monaco.json.jsonDefaults = {
    get diagnosticsOptions() {
      return options;
    },
    setDiagnosticsOptions(value: typeof options) {
      options = value;
    },
  };
});
afterEach(() => {
  app?.unmount();
  app = undefined;
  stopFeTestRuntime();
  vi.clearAllMocks();
});
function render() {
  const el = document.createElement('div');
  app = createApp(SettingsJson, { title: 'JSON' });
  app.mount(el);
  return el;
}
async function edit(el: HTMLElement, value: unknown) {
  const textarea = el.querySelector('textarea')!;
  textarea.value = JSON.stringify(value);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
}
const saveButton = (el: HTMLElement) => [...el.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Save')!;

it('refuses what is not settings before sending', async () => {
  const el = render();
  for (const [next, said] of [
    ['settings', 'must be a JSON object'],
    [{ ...snapshot.value!.values, general: {} }, '"general" isn\'t allowed here'],
    [{ ...snapshot.value!.values, features: { notARef: {} } }, '"notARef" doesn\'t name a feature'],
  ] as const) {
    await edit(el, next);
    expect(saveButton(el).disabled).toBe(true);
    expect(el.textContent).toContain(said);
  }
  expect(replaceAll).not.toHaveBeenCalled();
});

it('shows what the host refuses, and keeps the draft to be put right', async () => {
  const el = render();
  const next = structuredClone(snapshot.value!.values);
  next.packs.fixture.assistant = { name: 1 };
  replaceAll.mockResolvedValueOnce({ status: 'refused', problems: ['packs/fixture/assistant name: must be string'] });
  await edit(el, next);
  saveButton(el).click();
  await vi.waitFor(() => expect(el.textContent).toContain('packs/fixture/assistant name: must be string'));
  expect(JSON.parse(el.querySelector('textarea')!.value)).toEqual(next);
  expect(saveButton(el).disabled).toBe(true);
  next.packs.fixture.assistant = { name: 'Ada' };
  await edit(el, next);
  expect(saveButton(el).disabled).toBe(false);
});

it('saves a complete document with retained orphans and the original draft comparison', async () => {
  const el = render();
  const original = structuredClone(snapshot.value!.values);
  const next = structuredClone(original);
  next.packs.fixture.assistant = { name: 'Ada' };
  await edit(el, next);
  expect(saveButton(el).disabled).toBe(false);
  saveButton(el).click();
  await nextTick();
  expect(replaceAll).toHaveBeenCalledWith(next, { runId: 'editor-run', expected: { exists: true, value: original } });
});

it('saves from the text by the save key', async () => {
  const el = render();
  const next = structuredClone(snapshot.value!.values);
  next.packs.fixture.assistant = { name: 'Ada' };
  await edit(el, next);
  el.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 's' }));
  expect(replaceAll).toHaveBeenCalledOnce();
});

it('keeps a dirty draft on catalog changes, marks it from the new schemas and removes them on disposal', async () => {
  const el = render();
  await vi.waitFor(() => expect(options.schemas).not.toEqual([]));
  const next = structuredClone(snapshot.value!.values);
  next.packs.fixture.assistant = { name: 'Ada' };
  await edit(el, next);
  const text = el.querySelector('textarea')!.value;
  const current = snapshot.value!;
  snapshot.value = {
    ...current,
    catalog: {
      ...current.catalog,
      revision: 1,
      packs: {
        fixture: {
          assistant: {
            ...group,
            schema: { ...group.schema, properties: { name: { type: 'string', enum: [''] } } },
          },
        },
      },
    },
  };
  await nextTick();
  expect(el.querySelector('textarea')!.value).toBe(text);
  expect(JSON.stringify(options.schemas)).toContain('"enum":[""]');
  app?.unmount();
  app = undefined;
  expect(options.schemas).toEqual([]);
});

it('has a draft again the next time, checks it, and saves it over what it was written over', async () => {
  const original = structuredClone(snapshot.value!.values);
  await edit(render(), { ...original, general: {} });
  app?.unmount();
  snapshot.value = { ...snapshot.value!, runId: 'next-run' };
  let el = render();
  expect(el.textContent).toContain('"general" isn\'t allowed here');

  const next = structuredClone(original);
  next.packs.fixture.assistant = { name: 'Ada' };
  await edit(el, next);
  app?.unmount();
  el = render();
  expect(JSON.parse(el.querySelector('textarea')!.value)).toEqual(next);
  saveButton(el).click();
  await nextTick();
  expect(replaceAll).toHaveBeenCalledExactlyOnceWith(next, { runId: 'next-run', expected: { exists: true, value: original } });
  await nextTick();
  expect(surfaceDrafts(HOST.settings).names()).toEqual([]);
});

it.each<[string, SettingsWriteResult, 'nothing' | 'what was sent']>([
  ['saved', { status: 'saved' }, 'nothing'],
  ['refused', { status: 'refused', problems: ['no'] }, 'what was sent'],
])('has %s settings as they are when the page was left before the answer', async (_what, outcome, left) => {
  const answer = Promise.withResolvers<SettingsWriteResult>();
  replaceAll.mockReturnValueOnce(answer.promise);
  const el = render();
  const next = structuredClone(snapshot.value!.values);
  next.packs.fixture.assistant = { name: 'Ada' };
  await edit(el, next);
  saveButton(el).click();
  app?.unmount();
  answer.resolve(outcome);
  await vi.waitFor(() => expect(surfaceDrafts(HOST.settings).names()).toEqual(left === 'nothing' ? [] : ['json']));
  expect(saveButton(render()).disabled).toBe(left === 'nothing');
});

it('keeps what was written on the page as it was opened again, before an earlier save was answered', async () => {
  const answer = Promise.withResolvers<SettingsWriteResult>();
  replaceAll.mockReturnValueOnce(answer.promise);
  let el = render();
  const next = structuredClone(snapshot.value!.values);
  next.packs.fixture.assistant = { name: 'Ada' };
  await edit(el, next);
  saveButton(el).click();
  app?.unmount();
  el = render();
  next.packs.fixture.assistant = { name: 'Ada L.' };
  await edit(el, next);
  answer.resolve({ status: 'saved' });
  await answer.promise;
  await nextTick();
  expect(JSON.parse(el.querySelector('textarea')!.value)).toEqual(next);
});

it('holds a draft during data replacement and discards it without resetting stored preferences', async () => {
  const el = render();
  const next = structuredClone(snapshot.value!.values);
  next.packs.fixture.assistant = { name: 'Ada' };
  await edit(el, next);
  expect(saveButton(el).disabled).toBe(false);
  snapshot.value = { ...snapshot.value!, status: 'replacing' };
  await nextTick();
  expect(saveButton(el).disabled).toBe(true);
  snapshot.value = { ...snapshot.value!, status: 'ready' };
  await nextTick();
  [...el.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Discard changes')!.click();
  await nextTick();
  expect(JSON.parse(el.querySelector('textarea')!.value)).toEqual(snapshot.value!.values);
  expect(saveButton(el).disabled).toBe(true);
  expect(replaceAll).not.toHaveBeenCalled();
});
