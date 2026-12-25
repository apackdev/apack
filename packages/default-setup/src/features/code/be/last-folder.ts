// The folder that Code is over: the one it starts over the next time, and where new threads work (`workingFolder`).
import { create, query, write } from '#generated/ears.ts';

export const lastFolder = (): string | undefined => query('LastFolder').pickOne()?.path;

export function rememberFolder(path: string): void {
  const last = query('LastFolder').pickOne();
  if (!last) create('LastFolder', { path });
  else if (last.path !== path) write(last.id).set('path', path);
}
