import * as fs from 'node:fs/promises';

/** A path as a disk that tells neither case nor how an accent is written apart knows it: two spellings of one are equal */
export const looseSpelling = (path: string): string => path.normalize('NFC').toLowerCase();

/**
 * Whether something already has the name `source` is about to take, which `fs.rename` would write over. `source` itself
 * is not something else: where the disk does not tell names apart by case, a file's own name in another case finds
 * that file.
 */
export async function isNameTaken(source: string, target: string): Promise<boolean> {
  // Exactly: on Windows a file's number has 64 bits, and rounded two files may have the same
  const there = await fs.lstat(target, { bigint: true }).catch(() => undefined);
  if (!there) return false;
  const moving = await fs.lstat(source, { bigint: true });
  return !(looseSpelling(source) === looseSpelling(target) && there.dev === moving.dev && there.ino === moving.ino);
}
