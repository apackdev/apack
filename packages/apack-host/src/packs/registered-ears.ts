// The names and rules the app's database is held to: the host's and every registered pack's.
import type { RankDeclaration, RelationRules, RowRules } from '@elmdb/ears';
import { _shortCodeTypes, type PackEARS, type PackRegistration } from '@apackdev/sdk/framework';
import { HOST_ENTITY_TYPES } from '../app-state/index.ts';

/** The app's own EARS names, as a manifest writes them, which no pack may use as a key or a value */
export const appEARS = (): PackEARS => ({
  entities: Object.fromEntries(HOST_ENTITY_TYPES.map((type) => [type, type])),
  relKinds: {},
  roles: {},
});

/**
 * Each answer rebuilt when `derived` says the registrations changed: `registered` is what is registered now
 */
export function createRegisteredEars(registered: () => Iterable<PackRegistration>, derived: <T>(build: () => T) => () => T) {
  const entityTypes = derived(
    (): ReadonlySet<string> =>
      new Set<string>([...HOST_ENTITY_TYPES, ...[...registered()].flatMap((reg) => Object.values(reg.ears?.entities ?? {}))]),
  );
  const relationKinds = derived(
    (): ReadonlySet<string> => new Set<string>([...registered()].flatMap((reg) => Object.values(reg.ears?.relKinds ?? {}))),
  );
  const roles = derived(
    (): ReadonlySet<string> => new Set<string>([...registered()].flatMap((reg) => Object.values(reg.ears?.roles ?? {}))),
  );
  const rowRules = derived(
    (): ReadonlyMap<string, RowRules> =>
      new Map<string, RowRules>([...registered()].flatMap((reg) => Object.entries(reg.ears?.rowRules ?? {}))),
  );
  const rowDefaults = derived(() => new Map([...registered()].flatMap((reg) => Object.entries(reg.ears?.defaults ?? {}))));
  const relationRules = derived(
    (): ReadonlyMap<string, RelationRules> =>
      new Map<string, RelationRules>([...registered()].flatMap((reg) => Object.entries(reg.ears?.relationRules ?? {}))),
  );
  const rankIndexes = derived((): Readonly<Record<string, RankDeclaration>> =>
    Object.assign({}, ...[...registered()].map((reg) => reg.ears?.ranks ?? {})),
  );
  // Each prefix's entity type, from those same rules, so a pack's codes come and go with it
  const shortCodeTypes = derived(() => _shortCodeTypes([...rowRules()]));

  return {
    earsNames() {
      const { entities, relKinds, roles } = appEARS();
      const names = { entities: { ...entities }, relKinds: { ...relKinds }, roles: { ...roles } };
      for (const reg of registered()) {
        Object.assign(names.entities, reg.ears?.entities ?? {});
        Object.assign(names.relKinds, reg.ears?.relKinds ?? {});
        Object.assign(names.roles, reg.ears?.roles ?? {});
      }
      return names;
    },
    getRegisteredEntityTypes: entityTypes,
    getRegisteredRelationKinds: relationKinds,
    getRegisteredRoles: roles,
    getRowRules: (type: string) => rowRules().get(type),
    getRowDefaults: (type: string) => rowDefaults().get(type),
    getRelationRules: (kind: string) => relationRules().get(kind),
    getRankIndexes: () => rankIndexes(),
    entityTypeOfShortCode: (code: string) => shortCodeTypes()(code),
  };
}
