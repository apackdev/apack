// The names and rules that the app's database is held to: the host's and every registered pack's.
import type { RankDeclaration } from '@elmdb/ears';
import { _shortCodeTypes, type PackEARS } from '@apackdev/sdk/framework';
import { HOST_ENTITY_TYPES } from '../app-state/index.ts';

const OF_THE_APP: PackEARS = { entities: Object.fromEntries(HOST_ENTITY_TYPES.map((type) => [type, type])), relKinds: {}, roles: {} };

/** Each answer is built from what `registered` answers, again whenever `derived` says that has changed */
export function createRegisteredEars(registered: () => Iterable<{ readonly ears?: PackEARS }>, derived: <T>(build: () => T) => () => T) {
  /** What the app and the packs have in one part, by name */
  const all = <T>(part: (ears: PackEARS) => Readonly<Record<string, T>> | undefined) =>
    derived((): ReadonlyMap<string, T> => {
      const owners = [OF_THE_APP, ...[...registered()].flatMap(({ ears }) => ears ?? [])];
      return new Map(owners.flatMap((ears) => Object.entries(part(ears) ?? {})));
    });
  const entities = all((ears) => ears.entities);
  const relKinds = all((ears) => ears.relKinds);
  const roles = all((ears) => ears.roles);
  const rowRules = all((ears) => ears.rowRules);
  const rowDefaults = all((ears) => ears.defaults);
  const relationRules = all((ears) => ears.relationRules);
  const ranks = all((ears) => ears.ranks);
  const shortCodeTypes = derived(() => _shortCodeTypes([...rowRules()]));
  const typesIn = (names: () => ReadonlyMap<string, string>) => derived((): ReadonlySet<string> => new Set(names().values()));

  return {
    earsNames: () => ({
      entities: Object.fromEntries(entities()),
      relKinds: Object.fromEntries(relKinds()),
      roles: Object.fromEntries(roles()),
    }),
    getRegisteredEntityTypes: typesIn(entities),
    getRegisteredRelationKinds: typesIn(relKinds),
    getRegisteredRoles: typesIn(roles),
    getRowRules: (type: string) => rowRules().get(type),
    getRowDefaults: (type: string) => rowDefaults().get(type),
    getRelationRules: (kind: string) => relationRules().get(kind),
    getRankIndexes: derived((): Readonly<Record<string, RankDeclaration>> => Object.fromEntries(ranks())),
    entityTypeOfShortCode: (code: string) => shortCodeTypes()(code),
  };
}
