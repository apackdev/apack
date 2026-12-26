// The ids of rows: `<Type>-<suffix>`, the one record of a row's type. A window opens a row by its id alone, and stored
// documents hold ids, so nothing beside an id has to say what it is of.
import type { EARS } from './types.ts';

/** An id for a new row of `type`, whose suffix starts with the time: ids made later sort later, by and large */
export function newRowId(type: string, now: number): EARS.EntityId {
  const random = crypto.getRandomValues(new BigUint64Array(1))[0]!;
  return `${type}-${Math.floor(Math.max(0, now)).toString(36)}${random.toString(36)}`;
}

/** The type an id names */
export function entityTypeOf(id: string): EARS.Entity {
  const dash = id.indexOf('-');
  return dash === -1 ? id : id.slice(0, dash);
}
