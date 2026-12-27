// What the data has in it, for whoever looks without knowing the packs: the Developer page and the command line.
import type { EarsEngine } from '@elmdb/ears';
import { EMBEDDED_BY } from './row-rules.ts';
import type { Catalog } from './types.ts';

/** Fields that any row may have and few do, so an entity is said to have them only when a row does */
const RARE = ['trashedAt', 'contentKey', 'contentHash'];
/** How many rows tell what fields an entity has that declares none */
const SAMPLED = 100;

export function catalogOf(engine: EarsEngine): Catalog {
  const { types = {}, relations = {} } = engine.admin.getSchema();
  return {
    types: Object.entries(types).map(([name, { fields = {}, additionalFields }]) => {
      const rows = () => engine.query.of(name, { includeTrashed: true });
      const all = rows().count();
      const count = engine.query.of(name).count();
      const trashed = all - count;
      const holds = (field: string) =>
        field === 'trashedAt' ? trashed > 0 : engine.query.of(name).where(field, { isPresent: true }).exists();
      const declared = Object.keys(fields).filter((field) => field !== EMBEDDED_BY && (!RARE.includes(field) || holds(field)));
      const sampled = additionalFields
        ? rows()
            .offset(Math.max(0, all - SAMPLED))
            .limit(SAMPLED)
            .all()
            .flatMap((row) => Object.keys(row.fields))
        : [];
      return { name, count, trashed, fields: [...new Set([...declared, ...sampled])] };
    }),
    relations: Object.keys(relations),
  };
}
