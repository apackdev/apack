// How one content item's entity is removed — the one rule, for a caller that has only its entity type: the user answering
// "delete it" on an item their pack stopped shipping (`deleteContentItem`, `@apackdev/host`'s packs feature), which holds a
// content key and the entity type the applied content recorded. An entity type whose pack registered a `remove` writer has a
// delete of its own, which for a soft-deleting type is what keeps the user's undo.
import { type EARS as EARSTypes } from '@elmdb/ears';
import { untypedWrite } from '../ears/index.ts';
import { _contentWriterRegistry } from './writers.ts';

/** Removes the entity an item wrote, as whoever owns that entity type removes one: an entity type with no writer is destroyed */
export function removeContentEntity(entityType: string, id: EARSTypes.EntityId): void {
  const writer = _contentWriterRegistry.get(entityType);
  if (writer?.remove) writer.remove(id);
  else untypedWrite(id).destroy();
}
