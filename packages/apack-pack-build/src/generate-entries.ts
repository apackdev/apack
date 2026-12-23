/**
 * Generates a pack's `src/__generated__/`: one emitter per module, each in `generate/` with the ones it shares a subject
 * with, over the context one generation works from (`generate/context.ts`).
 */
import type { PackManifest } from '@apackdev/pack-format';
import {
  GENERATED_ENTITY_DESTINATIONS_FILE,
  GENERATED_EVENT_CONTRACTS_FILE,
  HEADER,
  STEPS_BUILD_MODULE,
  _depTypesFile,
  depFlowHelpersFile,
  depTypesHeader,
} from './generate/output.ts';
import { checkConventionalExports, entityDestinations, eventContracts } from './generate/targets.ts';
import { generateBackendEntry } from './generate/backend-entry.ts';
import { generateFrontendEntry } from './generate/frontend-entry.ts';
import { generateEars } from './generate/ears.ts';
import { generateFe, generatePaths, generateRef } from './generate/frontend.ts';
import { generateSettings, generateSettingsFe } from './generate/settings.ts';
import { generateState, generateStateFe, generateSystemSpecs } from './generate/state.ts';
import { generateEvents } from './generate/events.ts';
import { generateServices, generateTypes } from './generate/services.ts';
import { generatePackTypes, generateReferences, generateRepositories, generateRepository } from './generate/repositories.ts';
import { generateAppliers, generateContentRuntime, generateWorkers } from './generate/content.ts';
import { generateFlowHelpers, generateStepTypes } from './generate/flow-helpers.ts';
import { generateStepsBuild } from './generate/contributions.ts';
import { createGenerationContext, type GenerateEntriesOptions } from './generate/context.ts';

export {
  GENERATED_ENTITY_DESTINATIONS_FILE,
  GENERATED_EVENT_CONTRACTS_FILE,
  PACK_TYPES_FACADE,
  STEPS_BUILD_MODULE,
  WORKERS_DIR,
  _depTypesFile,
  _depTypesVersion,
} from './generate/output.ts';
export { emitEARS, entitiesWithoutShapes, mergeRegistries } from './generate/registry.ts';
export type { GenerateEntriesOptions } from './generate/context.ts';

/** The files to write, by path from the pack's root */
export async function generatePackFiles(manifest: PackManifest, opts: GenerateEntriesOptions): Promise<Record<string, string>> {
  const context = createGenerationContext(manifest, opts);
  const { depIds, depSnapshots, depFacades } = context;
  checkConventionalExports(context);

  const files: [string, string][] = (
    [
      [GENERATED_ENTITY_DESTINATIONS_FILE, JSON.stringify(entityDestinations(context), null, 2) + '\n'],
      [GENERATED_EVENT_CONTRACTS_FILE, JSON.stringify(eventContracts(context), null, 2) + '\n'],
      ['src/__generated__/pack-entry.ts', generateBackendEntry(context)],
      ['src/__generated__/pack-entry-fe.ts', generateFrontendEntry(context)],
      ['src/__generated__/ears.ts', generateEars(context)],
      ['src/__generated__/ref.ts', generateRef(context)],
      ['src/__generated__/paths.ts', generatePaths(context)],
      ['src/__generated__/settings.ts', await generateSettings(context)],
      ['src/__generated__/settings-fe.ts', generateSettingsFe(context)],
      ['src/__generated__/fe.ts', generateFe(context)],
      ['src/__generated__/system-specs.ts', generateSystemSpecs(context)],
      ['src/__generated__/events.ts', generateEvents(context)],
      ['src/__generated__/state.ts', generateState(context)],
      ['src/__generated__/state-fe.ts', generateStateFe(context)],
      ['src/__generated__/types.ts', generateTypes(context)],
      ['src/__generated__/services.ts', generateServices(context)],
      [
        'src/__generated__/runtime-services.ts',
        `${HEADER}
import { _createPackServices } from '@apackdev/sdk/services';
// No feature imports: module-level settings handles must not depend on the services import graph.
export const runtimeServices = _createPackServices();
`,
      ],
      ['src/__generated__/repository.ts', generateRepository(context)],
      ['src/__generated__/repositories.ts', generateRepositories(context)],
      ['src/__generated__/pack-types.ts', generatePackTypes(context)],
      // Each dependency's facade types, from its snapshot
      ...depIds.map((depId) => {
        const snap = depSnapshots.get(depId)!;
        return [_depTypesFile(depId), `${HEADER}${depTypesHeader(depId, snap.manifest.version)}\n${depFacades.get(depId)!}`];
      }),
      // Each dependency's flow helpers module and its declarations, from its snapshot
      ...[...depSnapshots].flatMap(([depId, snap]) =>
        snap.flowHelpers
          ? [
              [depFlowHelpersFile(depId, '.js'), `${HEADER}\n${snap.flowHelpers.module}`],
              [depFlowHelpersFile(depId, '.d.ts'), `${HEADER}\n${snap.flowHelpers.types}`],
            ]
          : [],
      ),
      ['src/__generated__/references.ts', generateReferences(context)],
      ['src/__generated__/appliers.ts', generateAppliers(context)],
      ['src/__generated__/workers.ts', generateWorkers(context)],
      ['src/__generated__/content-runtime.ts', generateContentRuntime(context)],
      ['src/__generated__/flow-helpers.ts', generateFlowHelpers(context)],
      ['src/__generated__/step-types.ts', generateStepTypes(context)],
      [STEPS_BUILD_MODULE, generateStepsBuild(context)],
    ] as [string, string][]
  ).filter(([, content]) => content);

  return Object.fromEntries(files);
}
