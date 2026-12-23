import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Loads the modules of a pack that its build runs: flows, step definitions and content compilers. They are TypeScript
 * read with the pack's own tsconfig, and each loader has its own instances, so a process that builds twice runs the
 * second build's files.
 *
 * **They are ES modules, as the pack's bundles and its editor take them**, whatever the nearest `package.json` says.
 * tsx goes by that, so a file under one without `"type": "module"`, or under none, would be CommonJS to it: one that
 * imports another then fails on its `export`, and on Node 24.22 none of them is found, since Node looks for the file
 * under the name tsx gave it.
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
  /** In the address of each module this loader loads, and of what is said to import the first */
  const namespace = randomUUID();
  // Registered before tsx, so it is what tsx asks where a module is and of which kind
  const formats = registerHooks({
    resolve(specifier, context, nextResolve) {
      const resolved = nextResolve(specifier, context);
      const isOurs = context.parentURL?.includes(namespace) && /\.tsx?$/.test(new URL(resolved.url).pathname);
      return isOurs ? { ...resolved, format: 'module' } : resolved;
    },
  });
  const modules = register({
    namespace,
    ...(fs.existsSync(tsconfig) && { tsconfig }),
    onImport: (url) => void (url.startsWith('file:') && read.add(fileURLToPath(url))),
  });
  return {
    read,
    importModule: (file) => modules.import(pathToFileURL(file).href, `${import.meta.url}?${namespace}`) as Promise<Record<string, unknown>>,
    async [Symbol.asyncDispose]() {
      await modules.unregister();
      formats.deregister();
    },
  };
}
