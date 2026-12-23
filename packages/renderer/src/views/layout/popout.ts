import { notify } from '@apackdev/sdk/fe';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import type { Surface } from '@/types';

/** Shows a surface in a window of its own, in front if it is in one already, or says that it couldn't be */
export async function popOut({ id, label }: Pick<Surface, 'id' | 'label'>): Promise<void> {
  try {
    await window.electronAPI?.surfaces?.popout(id, label);
  } catch (error) {
    notify({ kind: 'error', title: `Couldn’t open ${label} in its own window`, text: errorMessage(error) });
  }
}
