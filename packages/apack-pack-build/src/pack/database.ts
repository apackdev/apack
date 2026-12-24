// What a pack stores, held to the rules of the database itself. The app opens one database for all its packs, so a pack with
// a field, an index or a rank the engine doesn't take would keep the whole app from starting.
import type { EngineSchema } from '@elmdb/ears';
import { createTemporaryDatabases } from '@elmdb/ears/database';
import type { BuiltPackManifest } from '@apackdev/sdk/framework';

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

/** The database's schema with what these features declare */
function schemaWith(features: ReadonlyArray<BuiltPackManifest['features'][string]>): EngineSchema {
  const declared = <Part extends 'entities' | 'relations' | 'ranks'>(part: Part) =>
    Object.assign({}, ...features.map((feature) => feature[part])) as Record<
      string,
      NonNullable<BuiltPackManifest['features'][string][Part]>[string]
    >;
  return {
    types: declared('entities'),
    relations: declared('relations'),
    roles: features.flatMap(({ roles = [] }) => roles),
    ranks: declared('ranks'),
  };
}
