// What a pack contributes, captured once as it registers, and the lookup tables built from every registered pack's.
import { randomUUID } from 'node:crypto';
import type { MigrationLine, StepEntry } from '@apackdev/pack-format';
import type { ArtifactDefinition } from '@apackdev/sdk/artifacts';
import type { BlockDefinition } from '@apackdev/sdk/blocks';
import { SURFACE_EVENT_TYPES } from '@apackdev/sdk/events';
import {
  SYSTEM_EVENT_TYPES,
  type DeclarationData,
  type PackEventContracts,
  type PackFeature,
  type PackFeatureSystem,
  type PackRegistration,
} from '@apackdev/sdk/framework';
import { resolveName, type FeatureRef } from '@apackdev/sdk/ids';
import type { PackServiceAccess } from '@apackdev/sdk/services';
import type { StepBackendBinding } from '@apackdev/sdk/steps';
import { createApplierStore, createContentWriterStore } from './backend-extensions.ts';
import { createDesignationStore, createOwnedStepStore } from './extensions.ts';
import type { PackOrigin } from './registry.ts';
import type { PackServiceOwner } from './service-requirements.ts';
import { captureStepDeclaration } from './step-bindings.ts';

/** A registration's features, each with the ref it runs at, `<packId>/<featureId>` */
function featuresOf({ id, features = {} }: PackRegistration): Array<{ featureId: string; ref: FeatureRef; feature: PackFeature }> {
  return Object.entries(features).map(([featureId, feature]) => ({ featureId, ref: resolveName(featureId, id), feature }));
}

/** A registration's systems at their refs; `early` ones too, which the app starts itself, outside the bus */
function systemsOf(reg: PackRegistration): Array<{ ref: FeatureRef; system: PackFeatureSystem }> {
  return featuresOf(reg).flatMap(({ ref, feature }) => (feature.system ? [{ ref, system: feature.system }] : []));
}

/** The refs of the systems the bus runs for a registration, before or after it registers */
export function packSystemIds(reg: PackRegistration): FeatureRef[] {
  return systemsOf(reg).map(({ ref }) => ref);
}

/** Role → the ref of the feature playing it: its system and its surface share it */
function designationsOf(reg: PackRegistration): Record<string, FeatureRef> {
  return Object.fromEntries(featuresOf(reg).flatMap(({ ref, feature }) => (feature.designation ? [[feature.designation, ref]] : [])));
}

/** Capture ownership and collection membership once; executable values retain their identity. */
export function admitContributions(
  registration: PackRegistration,
  {
    steps: declarations,
    eventContracts,
    migrationOwner,
    serviceOwner,
    servicesForAction,
  }: {
    serviceOwner?: PackServiceOwner;
    servicesForAction: PackServiceAccess['servicesForAction'];
    steps?: DeclarationData<Record<string, StepEntry>>;
    eventContracts?: Readonly<PackEventContracts>;
    migrationOwner?: { version?: string; dependencies?: Readonly<Record<string, string>> };
  },
  origin?: PackOrigin,
) {
  const registrationId = randomUUID();
  const migrations = (line: MigrationLine) =>
    registration.migrations?.[line]?.map(({ target, description, up }) => Object.freeze({ target, description, up }));
  const steps = (registration.steps ?? []).map((binding) => {
    if (!declarations || !Object.hasOwn(declarations, binding.type))
      throw new Error(`Pack "${registration.id}" needs accepted declarations for step "${binding.type}"`);
    return [
      binding.type,
      Object.freeze({
        packId: registration.id,
        registrationId,
        servicesForAction,
        declaration: captureStepDeclaration(declarations[binding.type]),
        binding,
        ...(origin && { declarationRevision: origin.declarationRevision, buildRevision: origin.buildRevision }),
      }),
    ] as const;
  });
  return {
    id: registration.id,
    registrationId,
    serviceOwner,
    migrationOwner: migrationOwner && {
      id: registration.id,
      version: migrationOwner.version,
      dependencies: migrationOwner.dependencies,
      migrations: { app: migrations('app'), pack: migrations('pack') },
    },
    steps,
    systems: new Map(
      featuresOf(registration).flatMap(({ featureId, ref, feature }) =>
        feature.system
          ? [
              [
                ref,
                {
                  machine: feature.system.machine,
                  receives: [...eventContracts![featureId].system!.incoming, ...SYSTEM_EVENT_TYPES],
                  asks: new Map(Object.entries(eventContracts![featureId].system!.asks ?? {})),
                },
              ] as const,
            ]
          : [],
      ),
    ),
    surfaceEvents: new Map(
      featuresOf(registration).flatMap(({ featureId, ref, feature }) =>
        feature.surface ? [[ref, [...eventContracts![featureId].surface!.receives, ...SURFACE_EVENT_TYPES]] as const] : [],
      ),
    ),
    designations: designationsOf(registration),
    repositories: new Map(Object.entries(registration.repositories ?? {})),
    services: new Map(Object.entries(registration.services ?? {})),
    artifacts: (registration.artifacts ?? []).map((value) => [value.type, value] as const),
    blocks: (registration.blocks ?? []).map((value) => [value.type, value] as const),
    contentWriters: Object.entries(registration.contentWriters ?? {}),
    appliers: [...(registration.appliers ?? [])],
  };
}

export type AdmittedPackContributions = ReturnType<typeof admitContributions>;

/** Build candidate lookups without binding services or writing to the engine. */
export function buildContributionTables(packs: Iterable<AdmittedPackContributions>) {
  const tables = {
    designations: createDesignationStore(),
    steps: createOwnedStepStore<StepBackendBinding>(),
    artifacts: new Map<string, ArtifactDefinition>(),
    blocks: new Map<string, BlockDefinition>(),
    contentWriters: createContentWriterStore(),
    appliers: createApplierStore(),
    repositories: new Map<string, unknown>(),
  };
  for (const pack of packs) {
    tables.designations.register(pack.designations);
    for (const [type, value] of pack.steps) tables.steps.set(type, value, pack.id);
    for (const [type, value] of pack.artifacts) tables.artifacts.set(type, value);
    for (const [type, value] of pack.blocks) tables.blocks.set(type, value);
    for (const [name, value] of pack.contentWriters) tables.contentWriters.register(name, value, pack.id);
    tables.appliers.register(pack.id, pack.appliers);
    for (const [name, value] of pack.repositories) tables.repositories.set(name, value);
  }
  return tables;
}
