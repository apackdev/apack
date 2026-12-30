// Where a test's window keeps what was typed in it and isn't saved, in place of the disk the app keeps it on.
import type { DraftStore } from '../fe/window-drafts.ts';

/** Keeps drafts as text, as a disk does. The next window of a test has them again when it is given the same `disk` */
export const fakeDrafts = (disk = new Map<string, string>()): DraftStore => ({
  names: () => disk.keys(),
  get: (name) => (disk.has(name) ? (JSON.parse(disk.get(name)!) as unknown) : undefined),
  set: (name, draft) => void (draft === undefined ? disk.delete(name) : disk.set(name, JSON.stringify(draft))),
});
