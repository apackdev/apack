import type { PackConfig } from './types.ts';
import type { PackManifest } from '@apackdev/sdk/framework';
import { resolveContentSources, type ContentDependency } from './content/resolve.ts';

export interface PackConfigOptions {
  /** Dependencies whose content formats this pack's entries may name */
  dependencies?: ReadonlyMap<string, ContentDependency>;
}

export async function buildPackConfigFromManifest(
  manifest: PackManifest,
  packDir: string,
  options: PackConfigOptions = {},
): Promise<PackConfig> {
  return {
    name: manifest.id,
    // Both sections compile the same way; only a dataset is never written, which its format says
    sources: {
      ...resolveContentSources(manifest, packDir, options.dependencies),
      ...resolveContentSources(manifest, packDir, options.dependencies, 'datasets'),
    },
  };
}
