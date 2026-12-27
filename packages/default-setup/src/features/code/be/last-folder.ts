// The folder that Code is over: the one it starts over the next time, and where new threads work (`workingFolder`).
import { create, query, update } from '#generated/ears.ts';

export const lastFolder = (): string | undefined => query.of('LastFolder').first()?.path;

export function rememberFolder(path: string): void {
  const last = query.of('LastFolder').first();
  if (!last) create('LastFolder', { path });
  else if (last.path !== path) update(last.id, { path });
}
