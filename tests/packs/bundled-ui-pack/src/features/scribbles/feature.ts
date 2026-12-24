// A whole feature: what it stores, what the user sets, what its page reads, what it does when asked, and what it offers the
// rest of the app. The page is beside it (`page.vue`), and `tests/scribbles.spec.ts` asks it what the page would.
import { defineFeature, entity, text, type ChangesOf, type CommandScope, type IdOf, type ServicesOf } from '@apackdev/sdk/define';
import { create, query, transact, update, write } from '#generated/ears.ts';
import { emitFlowEvent } from '#generated/events.ts';
import { settingsOf } from '#generated/settings.ts';
import { flowEvents } from './flow-events.ts';
import { settings } from './settings.ts';

export const Scribble = entity({ title: text(), body: text({ default: '' }) }, { search: ['title', 'body'] });

export const scribbles = defineFeature({
  description: 'Short notes, written in an editor the pack ships itself.',
  entities: { Scribble },
  settings,
  surface: {
    label: 'Scribbles',
    icon: 'NotebookPen',
    page: './page.vue',
    opens: ['Scribble'],
    palette: [{ id: 'new', title: 'New scribble', event: { type: 'PAGE.RUN', name: 'new' } }],
  },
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
      const { title } = update(id, changes).row();
      emitFlowEvent('scribble.saved', { scribble: id, title });
    },
    remove: ({ id }: { id: IdOf<'Scribble'> }) => {
      write(id).destroy();
    },
  },
  search: ({ text, limit }) => {
    const found = text ? query('Scribble').search(text) : query('Scribble').orderBy('updatedAt', 'desc');
    const scribbles = found.limit(limit).pick(['title']);
    return scribbles.map(({ id, title }) => ({ id, title, open: { type: 'OPEN_ENTITY', id } }));
  },
  flowEvents,
  services: {
    scribbles: { write: (title: string, body: string) => transact(() => create('Scribble', { title, body }).id()) },
  },
});

declare module '@apackdev/sdk/define' {
  interface ScriptServices extends ServicesOf<typeof scribbles> {}
}
