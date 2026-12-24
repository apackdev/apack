// @vitest-environment jsdom
// An editable copy of something stored: what a person typed is kept until it is saved, whatever else happens to what is
// stored, and whatever happens to the component.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, defineComponent, effectScope, h, nextTick, ref, shallowRef, watchEffect, type EffectScope } from 'vue';
import type { Outcome } from '@apackdev/state';
import { useDraft, type Draft } from '../../src/fe/draft.ts';
import { startFeTestRuntime } from '../../src/testing/fe-runtime.ts';

type Row = { id: string; title: string; tags: string[]; icon?: string };
const ROW: Row = { id: 'Note-1', title: 'Stored', tags: ['a'] };
const done: Outcome<void, never> = { ok: true, value: undefined };
const refused = { ok: false, failure: { kind: 'taken', message: 'That title is taken' } } as const;

let stop: () => void;
let scope: EffectScope;
beforeEach(() => {
  stop = startFeTestRuntime();
  scope = effectScope();
});
afterEach(() => {
  scope.stop();
  stop();
});
const draftOf = <T extends object>(source: () => T | null | undefined): Draft<T> => scope.run(() => useDraft(source))!;

describe('useDraft', () => {
  it('takes what is stored into the fields nobody changed, and into the others not at all', () => {
    const stored = shallowRef<Row | undefined>();
    const form = draftOf(() => stored.value);
    expect([form.fields, form.dirty]).toEqual([undefined, false]);

    stored.value = ROW;
    expect([form.fields, form.dirty]).toEqual([ROW, false]);
    form.fields!.title = 'Typed';
    stored.value = { ...ROW, title: 'Changed elsewhere', tags: ['a', 'b'], icon: 'Star' };
    expect(form.fields).toEqual({ id: 'Note-1', title: 'Typed', tags: ['a', 'b'], icon: 'Star' });
    expect(form.dirty).toBe(true);

    form.fields!.title = 'Changed elsewhere';
    expect(form.dirty, 'what is stored, typed again, is no change').toBe(false);
  });

  it('never writes into what is stored', () => {
    const stored = shallowRef(ROW);
    const form = draftOf(() => stored.value);
    form.fields!.tags.push('b');
    expect(ROW.tags).toEqual(['a']);
    expect(form.dirty).toBe(true);
  });

  it('saves the changed fields and no other, a cleared one as `null`', async () => {
    const stored = shallowRef<Row>({ ...ROW, icon: 'Star' });
    const form = draftOf(() => stored.value);
    form.fields!.title = 'Typed';
    form.fields!.icon = undefined;
    const outcome = await form.save((changes, whole) => {
      expect(changes).toEqual({ title: 'Typed', icon: null });
      expect(whole).toEqual({ id: 'Note-1', title: 'Typed', tags: ['a'], icon: undefined });
      expect(() => structuredClone({ changes, whole }), 'plain data, as a message has to be').not.toThrow();
      stored.value = { id: 'Note-1', title: 'Typed', tags: ['a'] };
      return Promise.resolve(done);
    });
    expect(outcome).toBe(done);
    expect([form.dirty, form.fields]).toEqual([false, { id: 'Note-1', title: 'Typed', tags: ['a'] }]);
  });

  it('keeps everything typed when a save is refused, and says why until the next one', async () => {
    const form = draftOf(() => ROW);
    form.fields!.title = 'Taken';
    await form.save(() => Promise.resolve(refused));
    expect([form.fields!.title, form.dirty, form.saving, form.failure]).toEqual(['Taken', true, false, refused.failure]);
    await form.save(() => Promise.resolve(done));
    expect(form.failure).toBeUndefined();
  });

  it('keeps what is typed while a save is on its way, and saves in turn', async () => {
    const stored = shallowRef(ROW);
    const form = draftOf(() => stored.value);
    const answers: Array<() => void> = [];
    const write = (changes: { title?: string }) =>
      new Promise<typeof done>((resolve) => {
        answers.push(() => {
          stored.value = { ...stored.value, ...changes } as Row;
          resolve(done);
        });
      });
    form.fields!.title = 'One';
    const first = form.save(write);
    expect(form.saving, "at once, so a button can't be pressed twice").toBe(true);
    form.fields!.title = 'Two';
    const second = form.save(write);
    await nextTick();
    expect(answers, 'the second waits for the first').toHaveLength(1);
    answers[0]!();
    await first;
    expect([form.fields!.title, form.dirty, form.saving]).toEqual(['Two', true, true]);
    await nextTick();
    answers[1]!();
    await second;
    expect([stored.value.title, form.dirty, form.saving]).toEqual(['Two', false, false]);
  });

  it('empties the form of something new once it is saved', async () => {
    const form = draftOf(() => ({ title: '' }));
    form.fields!.title = 'New';
    await form.save((_changes, { title }) => Promise.resolve({ ok: true, value: title } as const));
    expect(form.fields).toEqual({ title: '' });
  });

  it('gives up what was typed when told to, and ends a save that throws', async () => {
    const form = draftOf(() => ROW);
    form.fields!.title = 'Typed';
    await expect(form.save(() => Promise.reject(new Error('a bug')))).rejects.toThrow('a bug');
    expect([form.saving, form.fields!.title]).toEqual([false, 'Typed']);
    form.reset();
    expect([form.fields, form.dirty]).toEqual([ROW, false]);
  });
});

describe('a draft in a component', () => {
  const stored: Record<string, Row> = { 'Note-1': ROW, 'Note-2': { ...ROW, id: 'Note-2' } };
  const Editor = defineComponent({
    name: 'NoteEditor',
    props: { id: { type: String, required: true } },
    setup(props) {
      const form = useDraft(() => stored[props.id]);
      const drawn = ref('');
      watchEffect(() => (drawn.value = `${form.fields?.title}${form.dirty ? '*' : ''}`));
      return () =>
        h('input', {
          value: form.fields?.title,
          title: drawn.value,
          onInput: (e: Event) => (form.fields!.title = (e.target as HTMLInputElement).value),
        });
    },
  });
  function mount(...ids: string[]) {
    const element = document.createElement('div');
    const open = ref(ids);
    const generation = ref(0);
    const app = createApp(
      defineComponent({ setup: () => () => open.value.map((id, nth) => h(Editor, { key: `${generation.value}:${nth}`, id })) }),
    );
    app.mount(element);
    const input = (nth = 0) => element.querySelectorAll('input')[nth]!;
    return {
      drawn: (nth?: number) => input(nth).title,
      async type(value: string, nth?: number) {
        input(nth).value = value;
        input(nth).dispatchEvent(new Event('input'));
        await nextTick();
      },
      async open(...next: string[]) {
        open.value = next;
        await nextTick();
      },
      async remount() {
        generation.value += 1;
        await nextTick();
      },
      unmount: () => app.unmount(),
    };
  }

  it('is there again when the component is, and when the same thing is open again', async () => {
    const editor = mount('Note-1');
    await editor.type('Typed');
    await editor.open('Note-2');
    expect(editor.drawn()).toBe('Stored');
    await editor.open('Note-1');
    expect(editor.drawn()).toBe('Typed*');
    await editor.remount();
    expect(editor.drawn()).toBe('Typed*');
    editor.unmount();
  });

  it("is one component's at a time", async () => {
    const editors = mount('Note-1', 'Note-1');
    await editors.type('Typed', 0);
    expect([editors.drawn(0), editors.drawn(1)]).toEqual(['Typed*', 'Stored']);
    editors.unmount();
  });
});
