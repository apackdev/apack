import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Loads the modules of a pack that its build runs: flows, step definitions and content compilers. They are TypeScript
 * read with the pack's own tsconfig, and each loader has its own instances, so a process that builds twice runs the
 * second build's files.
 *
 * The `@apackdev` packages a pack imports resolve to their `dist`, as in its bundles: `bin/source-hooks.mjs` gives a
 * checkout's source to the CLI's own imports alone.
 */
export async function loadPackModules(root: string): Promise<
  {
    importModule: (file: string) => Promise<Record<string, unknown>>;
    /** Every file loaded so far, the modules' own imports included */
    read: ReadonlySet<string>;
  } & AsyncDisposable
> {
  const { register } = await import('tsx/esm/api');
  const tsconfig = path.join(root, 'tsconfig.json');
  const read = new Set<string>();
  const modules = register({
    namespace: randomUUID(),
    ...(fs.existsSync(tsconfig) && { tsconfig }),
    onImport: (url) => void (url.startsWith('file:') && read.add(fileURLToPath(url))),
  });
  return {
    read,
    importModule: (file) => modules.import(pathToFileURL(file).href, import.meta.url) as Promise<Record<string, unknown>>,
    [Symbol.asyncDispose]: () => modules.unregister(),
  };
}
