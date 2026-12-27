// The queries and transactions the user kept from the console, a row each.
import { boundEars, type EARS, type FieldRule } from '@apackdev/sdk/ears';
import type { SavedQuery } from '../data.ts';

export const SAVED_QUERY_ENTITY = 'SavedQuery';
export const SAVED_QUERY_FIELDS = {
  name: { type: 'string' },
  kind: { type: 'enum', values: ['query', 'transaction'] },
  code: { type: 'string' },
} as const satisfies Record<Exclude<keyof SavedQuery, 'id'>, FieldRule>;

/** Every one of them, by name */
export function findSavedQueries(): SavedQuery[] {
  return boundEars()
    .query.of(SAVED_QUERY_ENTITY)
    .orderBy('name', 'asc', { locale: 'en' })
    .all(['name', 'kind', 'code']) as unknown as SavedQuery[];
}

/** Keeps `code` under `name`, instead of what that name held before */
export function saveQuery({ name, kind, code }: Omit<SavedQuery, 'id'>): string {
  const held = findSavedQueries().find((query) => query.name === name && query.kind === kind);
  if (!held) return boundEars().create(SAVED_QUERY_ENTITY, { name, kind, code });
  boundEars().update(held.id as EARS.EntityId, { code });
  return held.id;
}
