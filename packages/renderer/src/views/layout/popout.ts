import { onScopeDispose } from 'vue';
import { notify, type _HostBridge } from '@apackdev/sdk/fe';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import type { Surface } from '@/types';

/** Shows a surface in a window of its own, in front if it is in one already, or says that it couldn't be */
export async function popOut({ id, label }: Pick<Surface, 'id' | 'label'>): Promise<void> {
  try {
    await window.electronAPI?.surfaces?.popout(id);
  } catch (error) {
    notify({ kind: 'error', title: `Couldn't open ${label} in a new window`, text: errorMessage(error) });
  }
}

/** Says of a window like that, once it is closed, that what was typed in it and not saved is kept, and leads back to it */
export function useDraftsLeft(surfaceOf: (id: string) => Pick<Surface, 'id' | 'label'> | undefined): void {
  const bridge = (window as { electronAPI?: _HostBridge }).electronAPI?.drafts;
  const stop = bridge?.onLeft((id) => {
    const surface = surfaceOf(id);
    if (!surface) return;
    notify({
      kind: 'info',
      title: `Your unsaved changes in ${surface.label} are kept`,
      text: 'They are there when you open that window again, or restart apack.',
      action: { label: 'Open window', run: () => void popOut(surface) },
    });
  });
  onScopeDispose(() => stop?.());
}
