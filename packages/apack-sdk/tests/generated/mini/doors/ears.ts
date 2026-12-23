import { packEars } from '../../../../src/ears/index.ts';
import type { EntitiesIn, PackEars, RanksIn, RelationsIn, RolesIn, SchemaOf } from '../../../../src/generated/index.ts';
import type * as memos from '../features/memos/feature.ts';
import type * as notes from '../features/notes/entities.ts';

interface Entities extends EntitiesIn<typeof notes>, EntitiesIn<typeof memos> {}
interface Relations extends RelationsIn<typeof notes>, RelationsIn<typeof memos> {}
export interface PackSchema extends SchemaOf<
  Entities,
  Relations,
  RolesIn<typeof notes> | RolesIn<typeof memos>,
  RanksIn<typeof notes> | RanksIn<typeof memos>
> {}

export const { query, create, upsert, write, update, transact, newId, now, getAttr, afterCommit, savepoint }: PackEars<PackSchema> =
  packEars<PackSchema>();
