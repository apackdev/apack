// What goes on in a thread, as its dot shows it wherever the thread is shown.
import type { ThreadRow } from '#features/threads/be/thread-list.ts';
import { useSettings } from '#generated/fe.ts';
import type { ChatStateConfig } from '../be/types.ts';

/** Says it by the settings' name and colour for it */
export function useThreadStates(): (state: ThreadRow['state']) => Readonly<ChatStateConfig> | undefined {
  const { value: settings } = useSettings('threads');
  return (state) => settings.value?.chatStates.find(({ id }) => id === state);
}
