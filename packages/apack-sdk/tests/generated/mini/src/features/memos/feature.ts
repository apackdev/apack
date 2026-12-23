// A feature in one file, its entity included
import {
  choice,
  defineFeature,
  entity,
  optional,
  text,
  type ChangesOf,
  type CommandScope,
  type IdOf,
  type RowOf,
} from '../../../../../../src/define/index.ts';
import { create, query, update } from '../../__generated__/ears.ts';
import { ask, tell } from '../../__generated__/events.ts';

export const Memo = entity({ label: text(), category: text({ default: 'General' }), schema: optional(text()) }, { shortCode: 'MEM' });
export type Memo = RowOf<typeof Memo>;

export const memos = defineFeature({
  description: 'Memos',
  entities: { Memo },
  settings: { sort: choice({ options: ['label', 'category'], default: 'label' }) },
  views: {
    all: () => query('Memo').orderBy('label').pickAll(),
    byId: ({ id }: { id: IdOf<'Memo'> }) => query.ids(id).pickOne() ?? null,
  },
  commands: {
    add: ({ label }: { label: string }) => create('Memo', { label }).id(),
    change: ({ id, changes }: { id: IdOf<'Memo'>; changes: ChangesOf<typeof Memo> }) => {
      update(id, changes);
    },
    rename: ({ id, label }: { id: IdOf<'Memo'>; label: string }, { refuse }: CommandScope<'not-found'>) => {
      if (!query.ids(id).pickOne()) throw refuse('not-found', 'gone');
      update(id, { label });
      tell('notes', { type: 'NOTE.CLOSE' });
    },
    /** What it answers is what another feature does, which uses this one */
    notes: async () => {
      const counted = await ask('notes', 'count');
      return counted.ok ? counted.value : 0;
    },
  },
  surface: { label: 'Memos', icon: 'StickyNote', page: './page.vue', opens: ['Memo'] },
});
