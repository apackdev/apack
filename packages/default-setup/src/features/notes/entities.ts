import { bool, choice, entity, list, nullable, number, optional, relation, type RowOf, text } from '@apackdev/sdk/define';

export const Note = entity(
  {
    title: text(),
    content: text(),
    icon: nullable(text()),
    noteType: choice({ options: ['document', 'tasklist', 'task'] }),
    completed: bool(),
    hideCompletedChildren: bool(),
    displayOrder: number(),
    savedDisplayOrder: optional(number()),
    lastSeen: number(),
    favorite: optional(bool()),
    /** Hash of the content source at the last apply. Absent on user-created notes. */
    contentHash: optional(text()),
    /** Every note id the content's links name, derived from it (`syncReferences`); absent when it links to none */
    linkTargets: optional(list(text())),
  },
  {
    indexed: ['title', 'linkTargets'],
    search: { title: 3, content: 1 },
    changeOrder: true,
  },
);
export type Note = RowOf<typeof Note>;

export const relations = { references: relation() };
