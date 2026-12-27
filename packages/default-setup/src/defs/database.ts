/**
 * What the editor of the Developer page's console knows: exactly the names console code can use, so the editor's types and
 * what the code actually gets are one list. The runners provide them (`@apackdev/sdk/services`), and
 * the pack's `dsl.database.globals` names them all (`tests/defs/database-console-globals.spec.ts`).
 */

import { consoleEars } from '@apackdev/sdk/services';

/** The names of every installed pack's entities and relations. Only an app knows which there are, so here there are none */
export const EARS = consoleEars({ entities: {}, relKinds: {} });
export type { BaseEntity, Edge, QueryBuilder } from '@apackdev/sdk/ears';

// Read, by the names of the pack's entities
export { query, get, getField } from '#generated/ears.ts';
export { catalog } from '@apackdev/sdk/ears';
export { engineCalls } from '@apackdev/sdk/services';

// Write: only a transaction gets these; a query naming one fails with "<name> is not defined"
export { create, upsert, update, trash, restore, destroy, link, unlink, unlinkAll } from '#generated/ears.ts';
