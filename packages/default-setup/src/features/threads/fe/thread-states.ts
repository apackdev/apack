// What goes on in a thread, as its dot shows it wherever the thread is shown.
import type { ThreadRow } from '#features/threads/be/thread-list.ts';
import { useSettings } from '#generated/settings-fe.ts';
import { useState } from '#generated/state-fe.ts';
import type { ChatStateConfig } from '#generated/types.ts';

/** Says it by the settings' name and colour for it: what a flow shows on the thread for a while, or else what it has */
export function useThreadStates(): (thread: { id: string; state: ThreadRow['state'] }) => Readonly<ChatStateConfig> | undefined {
  const { value: settings } = useSettings('threads');
  const { child } = useState('threads');
  const { state: catalog } = useState(() => child('catalog'));
  return ({ id, state }) => {
    const shown = catalog.value?.data.chatStateOverrides[id]?.id ?? state;
    return settings.value?.chatStates.find((known) => known.id === shown);
  };
}
