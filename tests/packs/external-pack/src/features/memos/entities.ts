import { entity, optional, type RowOf, text } from '@apackdev/sdk/define';

export const Memo = entity(
  {
    /** Written memos have a title; an apply matches existing entities by it */
    title: optional(text()),
    text: text(),
  },
  {
    shortCode: 'MEM',
  },
);
export type Memo = RowOf<typeof Memo>;
