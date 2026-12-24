// Where the files are that a pack's definition names. It names each from the file that says so; a build names them from
// the pack's root.
import * as path from 'node:path';
import type { FilePath, Pack } from '@apackdev/sdk/define';
import type { FrontendModule } from '@apackdev/sdk/framework';

export function moduleFile(root: string, { at, path: named, file }: FrontendModule): string {
  return fromRoot(root, file, named, at.join('.'));
}

/** Where a path that `pack.ts` itself says leads */
export const packPath = (root: string, { file }: Pack, named: FilePath): string => fromRoot(root, file, named, 'pack.ts');

function fromRoot(root: string, file: string | undefined, named: FilePath, at: string): string {
  if (file === undefined) throw new Error(`${at} was not read from a file, so ${named} is relative to nothing`);
  return path
    .relative(root, path.resolve(root, path.dirname(file), named))
    .split(path.sep)
    .join('/');
}
