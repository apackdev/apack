// The queries and transactions the user kept from the console, a row each.
import { boundEars } from '@apackdev/sdk/ears';
import type { EARS } from '@apackdev/sdk/types';
import type { SavedQuery } from '../data.ts';

export const SAVED_QUERY_ENTITY = 'SavedQuery';

/** Every one of them, by name */
export function findSavedQueries(): SavedQuery[] {
  const held = boundEars().query(SAVED_QUERY_ENTITY).orderBy('name', 'asc').pick(['name', 'kind', 'code']) as unknown as SavedQuery[];
  return held.map(({ id, name, kind, code }) => ({ id, name, kind, code }));
}

/** Keeps `code` under `name`, instead of what that name held before */
export function saveQuery({ name, kind, code }: Omit<SavedQuery, 'id'>): string {
  const held = findSavedQueries().find((query) => query.name === name && query.kind === kind);
  if (!held) return boundEars().create(SAVED_QUERY_ENTITY, { name, kind, code }).id();
  return boundEars()
    .write(held.id as EARS.EntityId)
    .set('code', code)
    .id();
}
