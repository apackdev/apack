import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import { useSavedSetting } from '@apackdev/sdk/fe';
import type { SettingsWriteResult } from '@apackdev/sdk/types';
import { isEqual } from '@apackdev/sdk/utils/pure';
import { useDebouncedSave } from '../../composables/useDebounce.ts';
import { problemsWith, shownFor, valueFor, type FieldProblem, type SchemaField } from './schema-fields.ts';

/** How a control was changed: a key in a text is followed by the next, and a choice is made at once */
export type ChangeKind = 'typed' | 'chosen';

/** Those that show what is stored again when it can't be changed. In the others what was written stays, to be put right */
const CHOSEN: readonly SchemaField['kind'][] = ['switch', 'choice', 'color', 'directory', 'shortcut', 'names-to-remove'];

/** How long a field says that it was saved */
const SAID_MS = 2000;

export interface FieldDraftOptions {
  field: () => SchemaField;
  /** What is stored */
  read: () => unknown;
  /** Stores another value, and `undefined` for none */
  store: (value: unknown) => Promise<SettingsWriteResult>;
  /** Stores what it starts as */
  reset: () => Promise<SettingsWriteResult> | undefined;
  /** How many milliseconds typing rests before what is written is stored. Without it each key stores it */
  pause?: number;
}

/**
 * What the control of one field shows: what is stored, and over it what is written and isn't stored. That is a text
 * while it is being written, one with something wrong in it, and one that whoever stores it refused.
 */
export function useFieldDraft({ field, read, store, reset, pause }: FieldDraftOptions) {
  const draft = shallowRef<{ shown: unknown }>();
  const problems = shallowRef<readonly FieldProblem[]>([]);

  const isSaved = shallowRef(false);
  let saying: ReturnType<typeof setTimeout> | undefined;
  onScopeDispose(() => clearTimeout(saying));

  /** Says how a save ended */
  function take(result: SettingsWriteResult): void {
    clearTimeout(saying);
    isSaved.value = result.status === 'saved';
    if (result.status === 'refused') problems.value = [{ message: result.problems.join('; ') }];
    else saying = setTimeout(() => (isSaved.value = false), SAID_MS);
  }

  /** The draft that was last given to be stored, or says what is. As long as it is the one there is, nothing was written since */
  let given: typeof draft.value;

  const {
    value: stored,
    change: keep,
    isSaving,
  } = useSavedSetting(read, async (value) => {
    const result = await store(value);
    take(result);
    if (result.status === 'refused') {
      given = undefined;
      if (!CHOSEN.includes(field().kind)) draft.value ??= { shown: shownFor(field(), value) };
    }
    return result;
  });

  const shown = computed(() => (draft.value ? draft.value.shown : shownFor(field(), stored.value)));
  const findProblems = () => problemsWith(field(), shown.value);

  /** Stores what is written, if it can be, and once: by now something else may have been stored from elsewhere */
  function keepDraft() {
    if (!draft.value || draft.value === given || findProblems().length > 0) return;
    given = draft.value;
    const value = valueFor(field(), draft.value.shown);
    if (!isEqual(value, stored.value)) keep(value);
  }
  const { debounced: keepSoon, cancel } = useDebouncedSave(keepDraft, pause);

  function change(next: unknown, kind: ChangeKind) {
    isSaved.value = false;
    draft.value = { shown: next };
    if (kind === 'chosen') return settle();
    // What was said to be wrong is looked at again while it is put right, and nothing new is said before it is done
    if (problems.value.length > 0) problems.value = findProblems();
    if (pause === undefined) keepDraft();
    else keepSoon();
  }

  function forget() {
    cancel();
    draft.value = undefined;
    problems.value = [];
  }
  // What is stored from elsewhere takes the place of what was stored from here, and of what couldn't be. What was written
  // since stays, and what is only just being stored too: whoever is writing `1.` goes on from there, and not from `1`
  watch(read, (now, before) => {
    if (isSaving.value || isEqual(now, before)) return;
    if (problems.value.length > 0 || draft.value === given) forget();
  });

  /** The writing is done: it is stored now, or what is wrong with it is said */
  function settle() {
    cancel();
    if (!draft.value) return;
    problems.value = findProblems();
    keepDraft();
    if (problems.value.length === 0) draft.value = undefined;
  }

  return {
    shown,
    problems,
    /** Whether it was saved a moment ago */
    isSaved,
    change,
    settle,
    /** Whether it can be stored as it is, saying what is wrong when it can't */
    check(): boolean {
      settle();
      problems.value = findProblems();
      return problems.value.length === 0;
    },
    /** Makes it what it starts as again, and gives up what is written */
    async goBack(): Promise<void> {
      forget();
      const result = await reset();
      if (result) take(result);
    },
  };
}
