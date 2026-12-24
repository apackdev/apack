// Whether a pack's runtime is the one its accepted declarations describe, asked before any of it is registered.
import { isDeepStrictEqual } from 'node:util';
import { isPlainObject } from '@apackdev/sdk/utils/pure';
import {
  _packEntityTypes,
  _packRanks,
  _packRelationTypes,
  _packRoles,
  type DeclarationData,
  type NativePackDeclaration,
  type PackRegistration,
} from '@apackdev/sdk/framework';
import type { ContributionCatalog } from './catalog.ts';
import {
  apiBindingProblem,
  backendBindingProblem,
  backendContentBindingProblem,
  backendStepBindingProblem,
  backendViewerBindingProblem,
  migrationBindingProblem,
} from './declaration-binding.ts';
import { eventBindingProblem } from './event-binding.ts';
import { lifecycleBindingProblem } from './lifecycle-binding.ts';
import type { PackOrigin } from './registry.ts';

/** Each feature's settings definition, of the features that have one */
function settingsOf(features: Readonly<Record<string, { settings?: unknown }>> = {}): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(features)
      .filter(([, feature]) => feature.settings !== undefined)
      .map(([id, feature]) => [id, feature.settings]),
  );
}

/** What differs first between a native runtime and its admitted declaration; empty for one that differs as a whole */
function nativeBindingProblem(declaration: DeclarationData<NativePackDeclaration>, registration: PackRegistration): string | undefined {
  const problem =
    eventBindingProblem(declaration.eventContracts, registration.features ?? {}, true)
    ?? backendContentBindingProblem(declaration.content, registration)
    ?? backendViewerBindingProblem(declaration, registration)
    ?? apiBindingProblem(declaration.features, declaration, registration);
  if (problem) return problem;
  const { ears } = registration;
  if (!isDeepStrictEqual(ears?.relKinds ?? {}, _packRelationTypes(declaration))) return 'ears.relKinds';
  if (!isDeepStrictEqual(ears?.ranks ?? {}, _packRanks(declaration))) return 'ears.ranks';
  if (!isDeepStrictEqual(ears?.roles ?? {}, _packRoles(declaration))) return 'ears.roles';
  const declaredProblem =
    migrationBindingProblem(declaration.migrations, registration.migrations)
    ?? lifecycleBindingProblem(declaration.lifecycle, registration.lifecycle)
    ?? backendStepBindingProblem(declaration.steps, registration.steps);
  if (declaredProblem) return declaredProblem;

  // Absent is nothing declared, and `null` is a runtime that isn't one, so only `undefined` reads as empty
  const { features = {}, dependencies = {}, settings = {} } = registration;
  if (
    !isPlainObject(features)
    || !Object.values(features).every(isPlainObject)
    || !isDeepStrictEqual(Object.keys(features).sort(), Object.keys(declaration.features ?? {}).sort())
    || !isDeepStrictEqual(ears?.entities ?? {}, _packEntityTypes(declaration))
    || !isDeepStrictEqual(dependencies, declaration.dependencies ?? {})
    || !isDeepStrictEqual(settings, declaration.settings ?? {})
    || !isDeepStrictEqual(settingsOf(features), settingsOf(declaration.features))
  )
    return '';
  const cast = Object.entries(features).find(([id, feature]) => feature.designation !== declaration.features?.[id]?.designation);
  return cast && `features.${cast[0]}.designation`;
}

/**
 * Throws unless `registration`, its steps captured, is what was declared for it: a pack the host supplies against the
 * declaration it admitted before the code, a pack with an origin against the manifest that came with it, and one under
 * source authoring against the source's revision as well. `checkBinding` compares the facet being registered.
 */
export function checkAdmission({
  registration,
  origin,
  declarations,
  checkBinding,
}: {
  registration: PackRegistration;
  origin: PackOrigin | undefined;
  declarations: ReturnType<ContributionCatalog['getSnapshot']>;
  checkBinding: typeof backendBindingProblem;
}): void {
  const { id } = registration;
  const isBackend = checkBinding === backendBindingProblem;
  if (!origin) {
    const declaration = declarations.native.find((pack) => pack.id === id);
    if (!declaration) throw new Error(`Native pack "${id}" must declare its data before binding`);
    const problem = nativeBindingProblem(declaration, registration);
    if (problem !== undefined)
      throw new Error(`Native pack "${id}" runtime${problem && ` ${problem}`} does not match its admitted declarations`);
  }

  const source = declarations.sourcePacks.find((pack) => pack.manifest.id === id);
  if (
    source
    && (registration.declarationRevision !== source.declarationRevision || origin?.declarationRevision !== source.declarationRevision)
  ) {
    throw new Error(`Pack "${id}" runtime does not match its accepted source declarations`);
  }
  if (source?.eventContracts && isBackend && !isDeepStrictEqual(source.eventContracts, origin?.eventContracts)) {
    throw new Error(`Pack "${id}" runtime event contracts do not match its accepted source declarations`);
  }

  if (origin?.manifest && !origin.manifest.definition) {
    const { settings = {} } = registration;
    if (
      !isDeepStrictEqual(settingsOf(registration.features), settingsOf(origin.manifest.features))
      || !isDeepStrictEqual(settings, origin.manifest.extensions?.settings ?? {})
    ) {
      throw new Error(`Pack "${id}" runtime settings do not match its accepted declarations`);
    }
    const problem = checkBinding(origin.manifest, registration, origin.eventContracts);
    if (problem) throw new Error(problem);
  } else if (origin && !origin.manifest && isBackend) {
    const migrationProblem = migrationBindingProblem(undefined, registration.migrations);
    if (migrationProblem) throw new Error(`Pack "${id}" runtime ${migrationProblem} has no accepted migration declarations`);
    const problem = eventBindingProblem(origin.eventContracts, registration.features ?? {});
    if (problem) throw new Error(`Pack "${id}" runtime ${problem} has no matching admitted event contract`);
  }
}
