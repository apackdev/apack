// What a pack ships as content, from its definition: which folder is compiled how, for `compilePack`.
import type { ContentFormat, Pack } from '@apackdev/sdk/define';
import type { BuiltPackManifest as PackManifest, ContentFormatConfig } from '@apackdev/sdk/framework';
import { registrationOf } from '@apackdev/sdk/framework';
import type { ResolvedContentSource } from '../content/resolve.ts';
import type { PackConfig } from '../types.ts';
import { packPath } from './paths.ts';

export function contentConfig(root: string, pack: Pack, manifest: PackManifest): PackConfig {
  const { id, content = {} } = pack.definition;
  return {
    name: id,
    sources: Object.fromEntries(
      Object.entries(content).map(([key, source]): [string, ResolvedContentSource] => {
        const { path: named, onUserEdit, format } = typeof source === 'string' ? { path: source } : source;
        const read = { path: packPath(root, pack, named), onUserEdit };
        return [key, format ? { kind: 'format', ...read, formatRef: key, ...compiledBy(format) } : { kind: 'specialty', ...read }];
      }),
    ),
    // A flow is checked against the steps it may use
    loadDefinitions: async () => {
      const { steps = [], artifacts = [], blocks = [] } = registrationOf(pack, manifest);
      return { steps: [...steps], artifacts: [...artifacts], blocks: [...blocks] };
    },
  };
}

function compiledBy({ entity, identity, ...how }: ContentFormat): Pick<ResolvedContentSource & { kind: 'format' }, 'format' | 'compiler'> {
  const written = { entity: typeof entity === 'string' ? entity : [...entity], identity: [...identity] };
  return 'compile' in how
    ? { format: written, compiler: how.compile }
    : { format: { ...written, ...(how as Pick<ContentFormatConfig, 'format' | 'fields' | 'tree' | 'media'>) } };
}
