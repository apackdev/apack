import { getCurrentScope, nextTick, ref, shallowRef, watch, type Ref } from 'vue';
import type { SettingsWriteResult } from '../types/settings.ts';
import { isPlainObject } from '../utils/shared.ts';

// Stable object keys keep equivalent snapshots from discarding edits; array order remains significant.
const serialize = (value: unknown): string | undefined =>
  JSON.stringify(value, (_key, field) =>
    isPlainObject(field)
      ? Object.fromEntries(
          Object.keys(field)
            .sort()
            .map((key) => [key, field[key]]),
        )
      : field,
  );
const deserialize = <T>(value: string | undefined): T => (value === undefined ? (undefined as T) : JSON.parse(value));

/**
 * An editable copy of a JSON settings field (or undefined), scoped to a component or effect scope.
 * Persisted changes replace the draft; equivalent snapshots preserve pending edits. Saving remains explicit.
 */
export function useSettingsDraft<T>(read: () => T): Ref<T> {
  if (!getCurrentScope()) throw new Error('useSettingsDraft runs in a component or an effect scope: disposal stops it following settings');
  const stored = () => serialize(read());
  const draft = ref(deserialize<T>(stored())) as Ref<T>;
  watch(stored, (value) => {
    draft.value = deserialize(value);
  });
  return draft;
}

/**
 * A JSON settings field shown as the user changes it, each change saved as it is made. A save names the value it
 * replaces, so the next waits for the one before it to be answered, and says only what the field is by then. After a
 * refusal it shows what is stored, and gives up a change made while that save was on its way, which was made to it.
 */
export function useSavedSetting<T>(
  read: () => T,
  save: (value: T) => Promise<SettingsWriteResult>,
): {
  value: Readonly<Ref<T>>;
  change: (value: T) => void;
  /** Whether a change is on its way. While it is, what `read` answers anew may be that change, and else it is somebody else's */
  isSaving: Readonly<Ref<boolean>>;
} {
  if (!getCurrentScope()) throw new Error('useSavedSetting runs in a component or an effect scope: disposal stops it following settings');
  const stored = () => serialize(read());
  const value = shallowRef(deserialize<T>(stored()));
  const isSaving = shallowRef(false);
  let isUnsaved = false;
  // What is drawn from an object stays drawn from it until the field is another
  const showStored = () => {
    const now = stored();
    if (!isSaving.value && now !== serialize(value.value)) value.value = deserialize(now);
  };
  watch(stored, showStored);

  async function saveInTurn(): Promise<void> {
    isSaving.value = true;
    while (isUnsaved) {
      isUnsaved = false;
      const { status } = await save(value.value);
      if (status === 'refused') isUnsaved = false;
      // The settings the save was answered with reach a component's props as it is drawn again
      await nextTick();
    }
    isSaving.value = false;
    showStored();
  }

  return {
    value,
    change(next) {
      value.value = next;
      isUnsaved = true;
      if (!isSaving.value) void saveInTurn();
    },
    isSaving,
  };
}
