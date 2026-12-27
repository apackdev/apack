// What a pack stores, held to the rules of the database itself. The app opens one database for all its packs, so a pack with
// a field or an index that it doesn't take would keep the whole app from starting.
import { createTemporaryDatabases } from '@elmdb/ears/database';
import type { PackManifest } from '@apackdev/sdk/framework';
import { _engineSchema } from '@apackdev/sdk/runtime/internals';

/** What the database doesn't take of what a pack stores, each as the SDK or the database says it */
export function databaseProblems({ features }: PackManifest): string[] {
  const declared = Object.values(features);
  try {
    const schema = _engineSchema({
      entities: Object.assign({}, ...declared.map(({ entities }) => entities)),
      relations: Object.assign({}, ...declared.map(({ relations }) => relations)),
    });
    createTemporaryDatabases().open({ schema }).dispose();
    return [];
  } catch (error) {
    // All that is wrong with the schema comes in one message, each beginning with the place of it
    const problems = (error as Error).message.split(/; (?=(?:types|relations)\.)/);
    return problems.map((problem) => `The database doesn't take ${problem}`);
  }
}
