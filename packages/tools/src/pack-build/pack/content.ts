// What a pack ships as content, from its definition: which folder is read how.
import type { Pack } from '@apackdev/sdk/define';
import type { PackManifest } from '@apackdev/sdk/framework';
import type { PackContent } from '../content-compiler.ts';
import { packPath } from './paths.ts';

export function contentOf(root: string, pack: Pack, manifest: PackManifest): PackContent {
  const sources = Object.entries(pack.definition.content ?? {}).map(([key, { path, format }]) => [
    key,
    { path: packPath(root, pack, path), format, entities: manifest.content![key]!.entities },
  ]);
  return { packId: manifest.id, sources: Object.fromEntries(sources) };
}
