// What this window is doing to packs. It is kept here and not by the page that shows it, which may be closed while a
// download goes on and opened again before it is done.
import { shallowReactive } from 'vue';
import type { PacksAsks } from '@apackdev/host/fe';
import { askPacks } from '@/transport/packs';

const running = shallowReactive(new Map<string, string>());

/** What is being done, such as `Updating`, by the pack it is done to: its id, or where one that is new comes from */
export const packChanges: ReadonlyMap<string, string> = running;

/** Asks for a change to a pack, which is among `packChanges` until it is made. Throws why it isn't */
export async function changePack<K extends keyof PacksAsks>(
  pack: string,
  doing: string,
  name: K,
  args: PacksAsks[K]['args'],
): Promise<void> {
  // The backend refuses a second one while the first goes on, which stays the one that is shown
  const isFirst = !running.has(pack);
  if (isFirst) running.set(pack, doing);
  try {
    await askPacks(name, args);
  } finally {
    if (isFirst) running.delete(pack);
  }
}
