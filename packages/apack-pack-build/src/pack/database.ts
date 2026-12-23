// What a pack stores, held to the rules of the database itself. The app opens one database for all its packs, so a pack with
// a field, an index or a rank the engine doesn't take would keep the whole app from starting.
import type { EngineSchema } from '@elmdb/ears';
import { createTemporaryDatabases } from '@elmdb/ears/database';
import type { BuiltPackManifest } from '@apackdev/sdk/framework';
import { _withSdkIndexes, SDK_ENTITIES, SDK_REL_KINDS, SDK_RELATION_RULES, SDK_ROLES, SDK_ROW_RULES } from '@apackdev/sdk/types';

/** What the database doesn't take of what a pack stores, each as the engine says it */
export function databaseProblems({ features }: BuiltPackManifest): string[] {
  try {
    createTemporaryDatabases()
      .open(schemaWith(Object.values(features)))
      .dispose();
    return [];
  } catch (error) {
    const [first = '', ...listed] = (error as Error).message.split('\n');
    return (listed.length > 0 ? listed : [first]).map((problem) => `The database doesn't take ${problem.trim()}`);
  }
}

/** The database's schema with what these features declare beside what every pack has */
function schemaWith(features: ReadonlyArray<BuiltPackManifest['features'][string]>): EngineSchema {
  const declared = <Part extends 'entities' | 'relations' | 'ranks'>(part: Part) =>
    Object.assign({}, ...features.map((feature) => feature[part])) as Record<
      string,
      NonNullable<BuiltPackManifest['features'][string][Part]>[string]
    >;
  const sdkTypes = Object.values(SDK_ENTITIES).map((type) => [type, _withSdkIndexes(SDK_ROW_RULES[type])]);
  const sdkRelations = Object.values(SDK_REL_KINDS).map((kind) => [kind, SDK_RELATION_RULES[kind] ?? {}]);
  return {
    types: { ...Object.fromEntries(sdkTypes), ...declared('entities') },
    relations: { ...Object.fromEntries(sdkRelations), ...declared('relations') },
    roles: [...Object.values(SDK_ROLES), ...features.flatMap(({ roles = [] }) => roles)],
    ranks: declared('ranks'),
  };
}
