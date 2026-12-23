import { id, object, optional, text } from '../../../../../../src/define/index.ts';

export const flowEvents = {
  'note.renamed': object({ note: id('Note'), title: text(), was: optional(text()) }, { label: 'A note was renamed' }),
  'notes.sorted': object({}),
};
