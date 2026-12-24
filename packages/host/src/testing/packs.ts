import { defineFeature, definePack, type AnyFeature, type PackDefinition } from '@apackdev/sdk/define';
import { describePack } from '@apackdev/sdk/framework';
import { bindPack } from '../packs/bind.ts';
import type { LoadedPack } from '../packs/registry.ts';

/** A pack's definition without what a case doesn't turn on: the names and the words that every pack has to have */
export interface TestPack extends Omit<PackDefinition<never>, 'name' | 'features'> {
  name?: string;
  version?: string;
  features?: Readonly<Record<string, Partial<AnyFeature['definition']>>>;
}

/** The pack as the app has one that comes with it (`registerPack`), made of its definition as a build's is, without a build */
export function testPack({ version = '1.0.0', name, features = {}, ...pack }: TestPack): LoadedPack {
  const defined = definePack({
    ...pack,
    name: name ?? pack.id,
    features: Object.fromEntries(
      Object.entries(features).map(([id, feature]) => [
        id,
        defineFeature({ description: `The ${id} of a test`, ...feature }) as AnyFeature,
      ]),
    ),
  });
  const manifest = describePack(defined, { version });
  return { manifest, registration: bindPack(manifest, defined) };
}
