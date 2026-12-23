import { onScopeDispose, shallowRef, watch } from 'vue';
import { useSettingsSave, type SettingsSaveStatus } from '@apackdev/sdk/fe';
import { settingsPort } from '@/runtime/settings';

/** How long a page says that a change was saved */
const SAID_MS = 2000;

/** Saves settings, and says for a moment that the last change was stored, or why it wasn't */
export function useSettingsSaves() {
  const { save: last, update, reset } = useSettingsSave(settingsPort);
  const save = shallowRef<SettingsSaveStatus>(last.value);
  let saying: ReturnType<typeof setTimeout> | undefined;
  watch(last, (now) => {
    save.value = now;
    clearTimeout(saying);
    if (now.status === 'saved') saying = setTimeout(() => (save.value = { status: 'idle', problems: [] }), SAID_MS);
  });
  onScopeDispose(() => clearTimeout(saying));
  return { save, update, reset };
}
