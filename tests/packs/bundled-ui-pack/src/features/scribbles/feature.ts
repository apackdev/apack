// A whole feature: what it stores, what the user sets, what its page reads and what it does when asked. The page is beside
// it (`page.vue`), and `tests/scribbles.spec.ts` asks it what the page would.
import { defineFeature, entity, text, type ChangesOf, type CommandScope, type IdOf } from '@apackdev/sdk/define';
import { create, query, update, write } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
import { settings } from './settings.ts';

export const Scribble = entity({ title: text(), body: text({ default: '' }) });

export const scribbles = defineFeature({
  description: 'Short notes, written in an editor the pack ships itself.',
  entities: { Scribble },
  settings,
  surface: { label: 'Scribbles', icon: 'NotebookPen', page: './page.vue', opens: ['Scribble'] },
  views: {
    all: () => {
      const { order } = settingsOf('scribbles').get();
      const scribbles = query('Scribble');
      return (order === 'title' ? scribbles.orderBy('title') : scribbles.orderBy('updatedAt', 'desc')).pick(['title']);
    },
    byId: ({ id }: { id: IdOf<'Scribble'> }) => query.ids(id).pickOne() ?? null,
  },
  commands: {
    add: () => create('Scribble', { title: 'Untitled' }).id(),
    save: (
      { id, changes }: { id: IdOf<'Scribble'>; changes: ChangesOf<typeof Scribble> },
      { refuse }: CommandScope<'not-found' | 'untitled'>,
    ) => {
      if (!query.ids(id).exists()) throw refuse('not-found', 'This scribble was deleted');
      if (changes.title?.trim() === '') throw refuse('untitled', 'A scribble needs a title');
      update(id, changes);
    },
    remove: ({ id }: { id: IdOf<'Scribble'> }) => {
      write(id).destroy();
    },
  },
});
