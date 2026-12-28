import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Where the packages are that the checkout in `root` takes from a local checkout of another repository, by the paths its
 * overrides name. `npm run deps:local` writes those, none is ever committed, and npm links each one: what is read of it is
 * outside `root`.
 */
export function linkedPackageDirectories(root: string): string[] {
  const { overrides = {} } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
    overrides?: Record<string, unknown>;
  };
  return Object.values(overrides).flatMap((spec) =>
    typeof spec === 'string' && spec.startsWith('file:') ? [path.resolve(root, spec.slice('file:'.length))] : [],
  );
}
