import * as fs from 'node:fs';
import * as path from 'node:path';
import { createRequire } from 'node:module';

/**
 * The real directory of the package `name` as Node finds it from `owner`'s `node_modules` lookup, or undefined when it
 * isn't installed there. The lookup asks for `name/`, which is how a package named like a built-in module (`events`)
 * is reached: `require.resolve.paths` answers null for the bare name.
 */
export function findPackageDirectory(owner: string, name: string): string | undefined {
  for (const directory of createRequire(path.join(owner, 'package.json')).resolve.paths(`${name}/`) ?? []) {
    const candidate = path.join(directory, name);
    if (fs.statSync(path.join(candidate, 'package.json'), { throwIfNoEntry: false })?.isFile()) return fs.realpathSync.native(candidate);
  }
  return undefined;
}
