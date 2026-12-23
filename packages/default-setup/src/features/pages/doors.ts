// Stands in for the pack's `#generated` doors until a build writes those from `pack.ts`: the same functions, over what
// this feature declares alone. Then each import of it names `#generated/ears.ts` or `#generated/settings.ts`.
import { packEars } from '@apackdev/sdk/ears';
import type { EntitiesIn, PackEars, PackEarsSchema, PackSettings, RelationsIn } from '@apackdev/sdk/generated';
import type { NewOf, RowOf } from '@apackdev/sdk/define';
import type { BaseEntity } from '@apackdev/sdk/ears';
import { packSettings } from '@apackdev/sdk/services';
import type * as entities from './entities.ts';
import type { settings } from './settings.ts';

type Entities = EntitiesIn<typeof entities>;
type Kind = keyof RelationsIn<typeof entities> & string;

interface PagesSchema extends PackEarsSchema {
  shapes: { [Name in keyof Entities]: RowOf<Entities[Name]> };
  created: { [Name in keyof Entities]: BaseEntity & NewOf<Entities[Name]> };
  names: keyof Entities & string;
  relKinds: Kind;
  weightedKinds: Kind;
  roles: never;
  rankIndexes: never;
}

export const PACK = 'pages';

export const { query, create, upsert, write, update, transact, now }: PackEars<PagesSchema> = packEars<PagesSchema>();
export const { settingsOf } = packSettings<{ pages: typeof settings }, {}>(PACK) satisfies PackSettings<{ pages: typeof settings }, {}>;
