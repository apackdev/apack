// @vitest-environment jsdom
// What a person typed in a surface survives the remount a reconnect causes and the end of its window, and what is only of
// the moment the first of the two.
import { afterEach, expect, it } from 'vitest';
import { createApp, defineComponent, h, nextTick, ref } from 'vue';
import type { FeatureRef } from '../../src/ids/index.ts';
import { surfaceDrafts, useSurfaceDraft } from '../../src/fe/surface-draft.ts';
import { useSurfaceMemory } from '../../src/fe/surface-memory.ts';
import { bindFeHost, unbindFeHost } from '../../src/runtime/fe-host.ts';
import { fakeDrafts } from '../../src/testing/fake-drafts.ts';

const NOTES = 'pack/notes' as FeatureRef;

afterEach(() => unbindFeHost());

/** Opens a window in the place of the one before it, over what that one left on `disk` if there is one */
function bindWindow(disk?: Map<string, string>) {
  unbindFeHost();
  bindFeHost({
    ...(disk && { drafts: fakeDrafts(disk) }),
    catalog: {} as never,
    stateSystem: {} as never,
    settings: {} as never,
    prompts: {} as never,
    client: { tell() {}, ask: () => () => {}, watchView: () => () => {} },
    packs: {} as never,
  });
}

/** A component that edits a draft, as an editor's `v-model` would */
const Editor = defineComponent({
  props: {
    surface: { type: String, required: true },
    initial: { type: String, required: true },
  },
  setup(props) {
    const text = useSurfaceDraft(props.surface as FeatureRef, 'text', props.initial);
    return () =>
      h('input', {
        value: text.value,
        onInput: (e: Event) => {
          text.value = (e.target as HTMLInputElement).value;
        },
      });
  },
});

function mount(surface: FeatureRef, initial = 'initial') {
  const element = document.createElement('div');
  const generation = ref(0);
  const app = createApp(
    defineComponent({
      setup: () => () => h(Editor, { key: generation.value, surface, initial }),
    }),
  );
  app.mount(element);
  const input = () => element.querySelector('input')!;
  return {
    value: () => input().value,
    type(value: string) {
      input().value = value;
      input().dispatchEvent(new Event('input'));
    },
    remount: () => {
      generation.value += 1;
    },
    unmount: () => app.unmount(),
  };
}

it('hands the remounted surface what was typed before a reconnect remount', async () => {
  bindWindow();
  const editor = mount(NOTES);
  editor.type('typed');
  await nextTick();

  editor.remount();
  await nextTick();

  expect(editor.value(), 'the draft survives the remount a reconnect causes').toBe('typed');
  editor.unmount();
});

it("keeps each surface's draft to itself, and what a host without a disk was told no longer than that host", async () => {
  bindWindow();
  const notes = mount(NOTES);
  const other = mount('pack/other' as FeatureRef);
  notes.type('notes text');
  await nextTick();
  expect(other.value(), 'another surface has a draft of its own').toBe('initial');
  notes.unmount();
  other.unmount();

  bindWindow();
  const again = mount(NOTES, 'fresh');
  expect(again.value()).toBe('fresh');
  again.unmount();
});

it('has what was typed when the window opens the next time, until it is what it began as', async () => {
  const disk = new Map<string, string>();
  bindWindow(disk);
  const editor = mount(NOTES);
  editor.type('typed');
  await nextTick();

  bindWindow(disk);
  const again = mount(NOTES);
  expect(again.value()).toBe('typed');
  again.type('initial');
  await nextTick();
  expect([...disk], 'sent, saved or given up: nothing is left of it').toEqual([]);
  editor.unmount();
  again.unmount();
});

it('keeps what was changed in place, whoever still shows it', async () => {
  const disk = new Map<string, string>();
  bindWindow(disk);
  const files = useSurfaceDraft<string[]>(NOTES, 'files', []);
  files.value.push('a.txt');
  await nextTick();
  bindWindow(disk);
  const again = useSurfaceDraft<string[]>(NOTES, 'files', []);
  expect(again.value).toEqual(['a.txt']);
  again.value.pop();
  await nextTick();
  expect([...disk]).toEqual([]);
});

it('keeps nothing of an answer that was begun and taken back, whichever way', async () => {
  const disk = new Map<string, string>();
  bindWindow(disk);
  const replies = useSurfaceDraft<Record<string, string | undefined>>(NOTES, 'replies', {});
  replies.value.one = 'Well';
  await nextTick();
  expect(disk.size).toBe(1);
  replies.value.one = undefined;
  await nextTick();
  expect([...disk]).toEqual([]);
});

it('has no more of what is only of the moment than this window', async () => {
  const disk = new Map<string, string>();
  bindWindow(disk);
  const searched = useSurfaceMemory(NOTES, 'search', '');
  searched.value = 'milk';
  await nextTick();
  expect(useSurfaceMemory(NOTES, 'search', '').value, 'a remount is handed the same one').toBe('milk');
  expect([...disk]).toEqual([]);
  bindWindow(disk);
  expect(useSurfaceMemory(NOTES, 'search', '').value).toBe('');
});

it("gives a surface's state its own drafts by name", () => {
  const disk = new Map<string, string>();
  bindWindow(disk);
  surfaceDrafts(NOTES).set('note:1', { text: 'One' });
  surfaceDrafts('pack/other' as FeatureRef).set('note:2', { text: 'Two' });
  bindWindow(disk);
  const drafts = surfaceDrafts(NOTES);
  expect(drafts.names()).toEqual(['note:1']);
  expect(drafts.get('note:1')).toEqual({ text: 'One' });
  drafts.set('note:1', undefined);
  expect(drafts.names()).toEqual([]);
});
