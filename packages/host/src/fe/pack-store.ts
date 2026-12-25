// The packs whose frontends this window has registered, as an instance: the window creates one and binds its read face for
// the SDK's frontend lookups (`bindFeHost({ packs })`). It holds the code alone; what a pack says of it is in the catalog
// (`pack-catalog.ts`), which is also where every name is made sure to be one pack's.
import type { PackFERegistration, Surface, TextEditorExtensionsBinding } from '@apackdev/sdk/fe';
import type { FePackRegistryView } from '@apackdev/sdk/runtime';
import { resolveName } from '@apackdev/sdk/define';
import { createLogger } from '@apackdev/sdk/events';
import { settingsTargetPath, type SettingsTarget } from '@apackdev/sdk';

type PackComponent = NonNullable<PackFERegistration['settingsForms']>[string];

/** Which frontend of a pack it is. The app's own is of no build, and there when the backend isn't */
export interface FrontendIdentity {
  readonly build?: string;
  /** The registration of the pack's backend that it goes with (`LoadedPackEntry`) */
  readonly registrationId?: string;
}

/** A surface's code, with which frontend it is from. Another object for each frontend, though the components be the same */
export interface SurfaceFrontendBinding extends FrontendIdentity {
  readonly packId: string;
  readonly binding: Surface;
}

/** What a pack's frontend has for one settings page: a component that draws it all, or one for a part, by its path, and an icon */
interface SettingsPageComponents {
  readonly form?: PackComponent;
  readonly parts?: Readonly<Record<string, PackComponent>>;
  readonly icon?: PackComponent;
}

/** The window's registered pack frontends */
export interface FePackRegistry extends FePackRegistryView {
  /** Registers a pack's frontend in the place of the one there may be, and answers its surfaces, each at its feature's ref */
  registerPackFE(registration: PackFERegistration, identity?: FrontendIdentity): Surface[];
  /** Takes a pack's frontend out, and answers the surfaces it had */
  unregisterPackFE(packId: string): Surface[];
  surfaceBindings(): ReadonlyMap<string, SurfaceFrontendBinding>;
  /** Of the pack's registered frontend: another object for each, so one that is kept tells whether it is still that one */
  frontendIdentity(packId: string): FrontendIdentity | undefined;
  /** What draws a whole settings page, for one that its owner draws itself */
  settingsForm(target: SettingsTarget): PackComponent | undefined;
  /** The component that a part of that page names by `path` */
  settingsPart(target: SettingsTarget, path: string): PackComponent | undefined;
  /** What that page is listed with, where its feature has no surface whose icon that is */
  settingsIcon(target: SettingsTarget): PackComponent | undefined;
}

const pageKey = (target: SettingsTarget): string => settingsTargetPath(target).join('/');

/** What a pack's frontend has, each under the name it is looked up by. All of it is frozen: Vue makes no component in it reactive */
function partsOf(registration: PackFERegistration, { build, registrationId }: FrontendIdentity) {
  const { id: packId, settingsForms = {}, settingsParts = {} } = registration;
  const features = Object.entries(registration.features ?? {}).map(([id, feature]) => ({ ref: resolveName(id, packId), ...feature }));
  const bind = <T>(binding: T) => Object.freeze({ packId, build, binding });
  const byType = <T extends { type: string }>(parts: readonly T[] = []) => parts.map((part) => [part.type, bind(part)] as const);
  const page = (target: SettingsTarget, components: SettingsPageComponents) => [pageKey(target), components] as const;
  return {
    identity: Object.freeze({ build, registrationId }),
    surfaces: features.flatMap(({ ref, surface }) => {
      if (!surface) return [];
      const binding = Object.freeze({ ...surface, id: ref }) as Surface;
      return [[ref, Object.freeze({ packId, build, registrationId, binding })] as const];
    }),
    designations: features.flatMap(({ ref, designation }) => (designation ? [[designation, ref] as const] : [])),
    settingsPages: [
      ...features.map(({ ref, settingsForm: form, settingsParts: parts, settingsIcon: icon }) =>
        page({ kind: 'feature', featureRef: ref }, { form, parts, icon }),
      ),
      ...[...new Set([...Object.keys(settingsForms), ...Object.keys(settingsParts)])].map((groupId) =>
        page({ kind: 'pack', packId, groupId }, { form: settingsForms[groupId], parts: settingsParts[groupId] }),
      ),
    ],
    stepIcons: Object.entries(registration.steps ?? {}).map(([name, icon]) => [`${packId}/${name}`, icon] as const),
    artifacts: byType(registration.artifacts),
    blocks: byType(registration.blocks),
    referenceTypes: features.flatMap(({ references }) =>
      Object.entries(references?.types ?? {}).map(([type, drawn]) => [type, bind(Object.freeze({ ...drawn }))] as const),
    ),
    referenceCategories: features.flatMap(({ references }) =>
      Object.entries(references?.categories ?? {}).map(([id, category]) => [id, bind(Object.freeze({ ...category }))] as const),
    ),
    textEditor: Object.entries(registration.textEditor ?? {}).map(([groupId, extensions]): TextEditorExtensionsBinding =>
      Object.freeze({ ...bind(extensions), groupId }),
    ),
    appExtensions: Object.entries(registration.appExtensions ?? {}),
  };
}

type FrontendParts = ReturnType<typeof partsOf>;

/** Where two packs have a name, the one registered last has it: the other has been switched off, and is about to go */
function tablesOf(packs: ReadonlyMap<string, FrontendParts>) {
  const all = [...packs.values()];
  return {
    surfaces: new Map<string, SurfaceFrontendBinding>(all.flatMap(({ surfaces }) => surfaces)),
    designations: new Map(all.flatMap(({ designations }) => designations)),
    settingsPages: new Map<string, SettingsPageComponents>(all.flatMap(({ settingsPages }) => settingsPages)),
    stepIcons: new Map<string, PackComponent>(all.flatMap(({ stepIcons }) => stepIcons)),
    artifacts: new Map(all.flatMap(({ artifacts }) => artifacts)),
    blocks: new Map(all.flatMap(({ blocks }) => blocks)),
    referenceTypes: new Map(all.flatMap(({ referenceTypes }) => referenceTypes)),
    referenceCategories: new Map(all.flatMap(({ referenceCategories }) => referenceCategories)),
    textEditor: all.flatMap(({ textEditor }) => textEditor),
    appExtensions: new Map(all.flatMap(({ appExtensions }) => appExtensions)),
  };
}

const surfacesOf = ({ surfaces }: FrontendParts): Surface[] => surfaces.map(([, { binding }]) => binding);

export function createFePackRegistry(): FePackRegistry {
  const logger = createLogger('pack-frontends');
  let registered: ReadonlyMap<string, FrontendParts> = new Map();
  let tables = tablesOf(registered);
  const listeners = new Set<(packId: string) => void>();

  function publish(packId: string, next: ReadonlyMap<string, FrontendParts>): void {
    registered = next;
    tables = tablesOf(next);
    for (const listener of listeners) {
      try {
        listener(packId);
      } catch (error) {
        logger.error('A listener of the pack frontends failed', error instanceof Error ? error : new Error(String(error)));
      }
    }
  }

  return {
    registerPackFE(registration, identity = {}) {
      const parts = partsOf(registration, identity);
      publish(registration.id, new Map(registered).set(registration.id, parts));
      return surfacesOf(parts);
    },
    unregisterPackFE(packId) {
      const parts = registered.get(packId);
      if (!parts) return [];
      publish(packId, new Map([...registered].filter(([id]) => id !== packId)));
      return surfacesOf(parts);
    },
    onChanged(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    surfaces: () => [...tables.surfaces.values()].map(({ binding }) => binding),
    surfaceBindings: () => tables.surfaces,
    frontendIdentity: (packId) => registered.get(packId)?.identity,
    designation: (role) => tables.designations.get(role),
    settingsForm: (target) => tables.settingsPages.get(pageKey(target))?.form,
    settingsPart: (target, path) => tables.settingsPages.get(pageKey(target))?.parts?.[path],
    settingsIcon: (target) => tables.settingsPages.get(pageKey(target))?.icon,
    stepIcon: (type) => tables.stepIcons.get(type),
    artifactBindings: () => tables.artifacts,
    blockBindings: () => tables.blocks,
    referenceTypes: () => tables.referenceTypes,
    referenceCategories: () => tables.referenceCategories,
    textEditor: () => tables.textEditor,
    appExtension: (slot) => tables.appExtensions.get(slot),
  };
}
