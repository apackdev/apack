// The entities and relations that the app's database is held to: the host's and every registered pack's.
import type { DataRules, RowFacts, RowRules } from '@apackdev/sdk/ears';
import type { PackEARS } from '@apackdev/sdk/framework';
import type { EarsNames } from '@apackdev/sdk/runtime';
import { HOST_ENTITIES } from '../app-state/index.ts';

export interface RegisteredEars {
  /** Their names, as the code of the data console says them */
  earsNames(): EarsNames;
  /** Every one of them, with its rules */
  dataRules(): DataRules;
  /** What is known of the rows of an entity */
  readonly rowFacts: RowFacts;
}

const OF_THE_APP: PackEARS = {
  entities: Object.fromEntries(Object.keys(HOST_ENTITIES).map((type) => [type, type])),
  relKinds: {},
  rowRules: HOST_ENTITIES,
};

/** Each answer is built from what `registered` answers, again whenever `derived` says that has changed */
export function createRegisteredEars(
  registered: () => Iterable<{ readonly ears?: PackEARS }>,
  derived: <T>(build: () => T) => () => T,
): RegisteredEars {
  /** What the app and the packs have in one part, by name */
  const all = <T>(part: (ears: PackEARS) => Readonly<Record<string, T>> | undefined) =>
    derived((): ReadonlyMap<string, T> => {
      const owners = [OF_THE_APP, ...[...registered()].flatMap(({ ears }) => ears ?? [])];
      return new Map(owners.flatMap((ears) => Object.entries(part(ears) ?? {})));
    });
  const entities = all((ears) => ears.entities);
  const relKinds = all((ears) => ears.relKinds);
  const rowRules = all<RowRules>((ears) => ears.rowRules);
  const rowDefaults = all((ears) => ears.defaults);
  const relationRules = all((ears) => ears.relationRules);

  return {
    earsNames: () => ({ entities: Object.fromEntries(entities()), relKinds: Object.fromEntries(relKinds()) }),
    dataRules: derived(() => ({
      entities: Object.fromEntries([...entities().values()].map((type) => [type, rowRules().get(type) ?? {}])),
      relations: Object.fromEntries([...relKinds().values()].map((kind) => [kind, relationRules().get(kind) ?? {}])),
    })),
    rowFacts: { rulesOf: (type) => rowRules().get(type), defaultsOf: (type) => rowDefaults().get(type) },
  };
}
