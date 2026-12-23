// What this feature stores, each exported under its type's name
import { entity, text, type RowOf } from '@apackdev/sdk/define';

export const __ENTITY__ = entity({
  title: text(),
  body: text({ default: '' }),
});
export type __ENTITY__ = RowOf<typeof __ENTITY__>;
