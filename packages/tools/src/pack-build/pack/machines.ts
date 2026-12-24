// The machines of a pack, each with the module that says it: what `apack pack validate` reads the graphs of.
import type { FrontendModule, PackManifest } from '@apackdev/sdk/framework';
import type { MachineSource } from '../validate-graphs.ts';
import { moduleFile } from './paths.ts';

export function machinesOf(root: string, { features }: PackManifest, modules: readonly FrontendModule[]): MachineSource[] {
  const systems = Object.keys(features).filter((id) => features[id].system);
  const surfaces = modules.filter(({ at: [part, , of, name] }) => part === 'features' && of === 'surface' && name === 'state');
  return [
    ...systems.map((id): MachineSource => ({
      ref: id,
      file: `src/features/${id}/feature.ts`,
      exportName: id,
      part: 'system',
      path: ['features', id, 'system'],
    })),
    ...surfaces.map((module): MachineSource => ({
      ref: `surface:${module.at[1]}`,
      file: moduleFile(root, module),
      exportName: 'default',
      path: module.at,
    })),
  ];
}
