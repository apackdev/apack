import type { Plugin, Rollup } from 'vite';

/** Whether a module is the package's own code. A `?worker` import of one is a line of ours: it only names the worker's file. */
export const isFromPackage = (id: string, name: string): boolean => id.includes(`/node_modules/${name}/`) && !id.includes('?');

/**
 * Refuses a build in which a window loads the package `name` as it starts, and names the modules it comes through.
 *
 * What starts is every entry but the package's own: the window's page, and each shared module that a pack's frontend may
 * import. Only a static import counts, since an `import()` is what loads the package later.
 */
export function loadedOnDemand(name: string): Plugin {
  const isOf = (id: string) => isFromPackage(id, name);
  const refuse = (context: Rollup.PluginContext, reason: string) =>
    context.error(`${name} would load as a window starts: ${reason}. Load it with an import() where it is first needed.`);

  return {
    name: `loaded-on-demand:${name}`,
    generateBundle(_options, bundle) {
      const entries = [...this.getModuleIds()].filter((id) => this.getModuleInfo(id)?.isEntry && !isOf(id));
      const importerOf = new Map<string, string | undefined>(entries.map((id) => [id, undefined]));
      for (const id of importerOf.keys()) {
        if (isOf(id)) {
          const path = [id];
          for (let importer = importerOf.get(id); importer; importer = importerOf.get(importer)) path.unshift(importer);
          refuse(this, path.join(' imports '));
        }
        for (const imported of this.getModuleInfo(id)?.importedIds ?? []) {
          if (!importerOf.has(imported)) importerOf.set(imported, id);
        }
      }

      // A module that starts can share a chunk with the package, which then loads whole
      const chunks = new Map(Object.values(bundle).flatMap((output) => (output.type === 'chunk' ? [[output.fileName, output]] : [])));
      const starting = new Set([...chunks.values()].filter((chunk) => chunk.isEntry && !isOf(chunk.facadeModuleId ?? '')));
      for (const chunk of starting) {
        if (chunk.moduleIds.some(isOf)) {
          const others = chunk.moduleIds.filter((id) => importerOf.has(id));
          refuse(this, `it is in the chunk ${chunk.fileName} with ${others.join(', ')}`);
        }
        for (const imported of chunk.imports) if (chunks.has(imported)) starting.add(chunks.get(imported)!);
      }
    },
  };
}
