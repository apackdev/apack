// An editable copy of something stored. What a person typed is theirs until it is saved, and every other field follows
// what is stored, whoever changes it.
import { computed, getCurrentInstance, inject, onScopeDispose, reactive, shallowReactive, shallowRef, watch } from 'vue';
import type { Outcome } from '@apackdev/state';
import { isEqual } from '../utils/shared.ts';
import { PAGE } from './place.ts';
import { plainData } from './plain-data.ts';
import { windowMemory } from './window-memory.ts';

/** The fields a person changed, each with its new value: `null` for one they cleared, as `ChangesOf` takes it */
export type Edits<T> = { -readonly [Field in keyof T]?: undefined extends T[Field] ? T[Field] | null : T[Field] };

type Failure = { readonly kind: string; readonly message: string };

/** What a form edits. Reactive: read its members where they are used rather than taking it apart */
export interface Draft<T extends object> {
  /** The fields to edit, `v-model="form.fields.label"`. Nothing while the source has nothing */
  readonly fields: T | undefined;
  /** Whether a person changed something that isn't saved */
  readonly dirty: boolean;
  readonly saving: boolean;
  /** Why the last save didn't happen, for the form to say. The next one clears it */
  readonly failure: Failure | undefined;
  /**
   * Saves with `write`, which is given the changed fields and the whole. When it answers `ok` those fields follow the
   * source again; when it doesn't, everything typed stays. What is typed meanwhile stays either way, and one save waits
   * for the one before it. Answers what `write` did.
   */
  save<Value, Refusal extends Failure>(
    write: (changes: Edits<T>, whole: T) => Promise<Outcome<Value, Refusal>>,
  ): Promise<Outcome<Value, Refusal>>;
  /** Gives up what was typed */
  reset(): void;
}

type Row = Record<string, unknown>;

/** One draft, which outlives the component that shows it while it holds something unsaved */
interface Kept {
  /** What is stored, as the source last said */
  stored: Row;
  readonly fields: Row;
  saves: number;
  failure?: Failure;
  /** The save on its way, which the next one waits for */
  last?: Promise<void>;
  /** A mounted component edits it. A second one on the same thing has a draft of its own */
  isShown: boolean;
}

/**
 * An editable copy of what `source` answers, for a form:
 *
 * ```ts
 * const form = useDraft(() => open.data);
 * const save = () => form.save((changes) => run.update({ id: open.data!.id, changes }));
 * ```
 * ```html
 * <TextField v-if="form.fields" v-model="form.fields.label" />
 * <Button :disabled="!form.dirty || form.saving" @click="save">Save</Button>
 * ```
 *
 * A field the person hasn't touched shows what is stored, also when something else changes it. One they have keeps what
 * they typed until a save answers `ok`: opening another thing, going to another surface and a reconnect don't lose it.
 * Which thing it is a draft of is its `id`, so a source of something new has none: `useDraft(() => ({ label: '' }))`.
 */
export function useDraft<T extends object>(source: () => T | null | undefined): Draft<T> {
  const place = draftPlace();
  const memory = place === undefined ? new Map<string, unknown>() : windowMemory();
  const shown = shallowRef<Kept>();
  let name: string | undefined;

  const leave = () => {
    if (!shown.value) return;
    shown.value.isShown = false;
    forget(memory, name!, shown.value);
    shown.value = undefined;
  };

  watch(
    // Copied, which also reads every part of it: whatever changes in it is heard
    () => plainData(source() ?? undefined) as Row | undefined,
    (stored) => {
      if (!stored) return leave();
      const next = `draft:${place}:${String(stored.id ?? '')}`;
      if (shown.value && next === name) return takeStored(shown.value, stored);
      leave();
      name = next;
      shown.value = takeUp(memory, name, stored);
    },
    // At once, so an answer to a save finds what the save changed
    { immediate: true, flush: 'sync' },
  );
  onScopeDispose(leave);

  const dirty = computed(() => shown.value !== undefined && isDirty(shown.value));
  return {
    get fields() {
      return shown.value?.fields as T | undefined;
    },
    get dirty() {
      return dirty.value;
    },
    get saving() {
      return (shown.value?.saves ?? 0) > 0;
    },
    get failure() {
      return shown.value?.failure;
    },
    save(write) {
      const draft = shown.value;
      const at = name!;
      if (!draft) throw new Error('This draft has nothing to save: its source has nothing yet');
      // Said at once, so a button that waits for it can't be pressed twice
      draft.saves += 1;
      const next = () => attempt(draft, write as Write);
      const save = (draft.last ? draft.last.then(next) : next()).finally(() => {
        draft.saves -= 1;
        if (draft.saves === 0) draft.last = undefined;
        forget(memory, at, draft);
      });
      draft.last = save.then(
        () => {},
        () => {},
      );
      return save as ReturnType<typeof write>;
    },
    reset() {
      const draft = shown.value;
      if (!draft) return;
      draft.failure = undefined;
      for (const field of Object.keys(editsOf(draft))) put(draft.fields, field, draft.stored[field]);
    },
  };
}

type Write = (changes: Row, whole: Row) => Promise<Outcome<unknown, Failure>>;

async function attempt(draft: Kept, write: Write): Promise<Outcome<unknown, Failure>> {
  draft.failure = undefined;
  const changes = editsOf(draft);
  const sent = plainData(draft.fields);
  const outcome = await write(changes, sent);
  if (!outcome.ok) {
    draft.failure = outcome.failure;
    return outcome;
  }
  for (const field of Object.keys(changes)) {
    if (isEqual(draft.fields[field], sent[field])) put(draft.fields, field, draft.stored[field]);
  }
  return outcome;
}

/** The draft kept under `name` when nobody shows it, or a new one */
function takeUp(memory: Map<string, unknown>, name: string, stored: Row): Kept {
  const kept = memory.get(name) as Kept | undefined;
  if (kept && !kept.isShown) {
    kept.isShown = true;
    takeStored(kept, stored);
    return kept;
  }
  const draft: Kept = shallowReactive({
    stored,
    fields: reactive(plainData(stored)),
    saves: 0,
    failure: undefined,
    last: undefined,
    isShown: true,
  });
  if (!kept) memory.set(name, draft);
  return draft;
}

/** Lets a draft go once nobody shows it and it holds nothing unsaved */
function forget(memory: Map<string, unknown>, name: string, draft: Kept): void {
  if (!draft.isShown && draft.saves === 0 && !isDirty(draft) && memory.get(name) === draft) memory.delete(name);
}

/** Takes what is stored now into every field nobody changed */
function takeStored(draft: Kept, stored: Row): void {
  const before = draft.stored;
  for (const field of new Set([...Object.keys(before), ...Object.keys(stored)])) {
    if (isEqual(draft.fields[field], before[field])) put(draft.fields, field, stored[field]);
  }
  draft.stored = stored;
}

function put(fields: Row, field: string, value: unknown): void {
  // The same value stays the same object, so what is drawn from it stays drawn
  if (isEqual(fields[field], value)) return;
  if (value === undefined) delete fields[field];
  else fields[field] = plainData(value);
}

function editsOf({ stored, fields }: Kept): Row {
  const names = [...new Set([...Object.keys(stored), ...Object.keys(fields)])];
  const edited = names.filter((field) => !isEqual(fields[field], stored[field]));
  return Object.fromEntries(edited.map((field) => [field, fields[field] === undefined ? null : plainData(fields[field])]));
}

const isDirty = (draft: Kept): boolean => Object.keys(editsOf(draft)).length > 0;

/** How many drafts each mounted component has asked for */
const asked = new WeakMap<object, number>();

/**
 * Which draft this is of all in the window: the page, the component and which of its drafts. The component has the same
 * one when it is mounted again. Outside a component there is nothing to mount again, and none
 */
function draftPlace(): string | undefined {
  const component = getCurrentInstance();
  if (!component) return undefined;
  const nth = asked.get(component) ?? 0;
  asked.set(component, nth + 1);
  return [inject(PAGE, undefined) ?? '', component.type.__name ?? component.type.name ?? '', nth].join(':');
}
