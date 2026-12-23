// What a build makes of a pack once its `pack.ts` has run.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Pack } from '@apackdev/sdk/define';
import { describePack, frontendModulesOf } from '@apackdev/sdk/framework';
import type { PackConfig } from '../types.ts';
import { definitionProblems, undefinedParts } from './checks.ts';
import { contentConfig } from './content.ts';
import { typedDoors } from './doors.ts';
import { frontendModules } from './frontend.ts';
import { listPack } from './listing.ts';
import { oldManifest, type OldManifest } from './old-manifest.ts';

export interface DescribedPack extends OldManifest {
  /** What is compiled into its content */
  readonly content: PackConfig;
  /** Every module generated for it, by path from the pack's root: its typed doors, and what its frontend is entered by */
  readonly generated: Readonly<Record<string, string>>;
}

/**
 * Describes the pack at `root` and holds what it says against the files there. Throws everything that has to change
 * before it can be built, in one error.
 */
export function describePackSource(root: string, pack: Pack): DescribedPack {
  // Nothing below can read a pack with holes in it
  const holes = undefinedParts(pack);
  if (holes.length > 0) throw new Error(holes.join('\n'));
  const { version, license } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as Record<string, string | undefined>;
  const modules = frontendModulesOf(pack);
  const manifest = describePack(pack, { version: version ?? '', license }, [
    ...(version ? [] : ['package.json has to say the version of the pack']),
    ...definitionProblems(root, pack, modules),
  ]);
  return {
    ...oldManifest(root, pack, manifest, modules),
    content: contentConfig(root, pack, manifest),
    generated: { ...typedDoors(listPack(root)), ...frontendModules(root, manifest, modules) },
  };
}
