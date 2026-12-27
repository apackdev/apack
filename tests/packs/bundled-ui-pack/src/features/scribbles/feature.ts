// A whole feature: what it stores, what the user sets, what its page reads, what it does when asked, and what it offers the
// rest of the app. The page is beside it (`page.vue`), and `tests/scribbles.spec.ts` asks it what the page would.
import { defineFeature, entity, text, type ChangesOf, type CommandScope, type IdOf, type ServicesOf } from '@apackdev/sdk/define';
import { create, destroy, get, query, transact, update } from '#generated/ears.ts';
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
      const scribbles = query.of('Scribble');
      const inOrder = order === 'title' ? scribbles.orderBy('title', 'asc', { locale: 'en' }) : scribbles.orderBy('updatedAt', 'desc');
      return inOrder.all(['title']);
    },
    byId: ({ id }: { id: IdOf<'Scribble'> }) => get(id),
  },
  commands: {
    add: () => create('Scribble', { title: 'Untitled' }),
    save: (
      { id, changes }: { id: IdOf<'Scribble'>; changes: ChangesOf<typeof Scribble> },
      { refuse }: CommandScope<'not-found' | 'untitled'>,
    ) => {
      const scribble = get(id);
      if (!scribble) throw refuse('not-found', 'This scribble was deleted');
      if (changes.title?.trim() === '') throw refuse('untitled', 'A scribble needs a title');
      update(id, changes);
      emitFlowEvent('scribble.saved', { scribble: id, title: changes.title ?? scribble.title });
    },
    remove: ({ id }: { id: IdOf<'Scribble'> }) => {
      destroy(id);
    },
  },
  search: ({ text, limit }) => {
    const found = text ? query.of('Scribble').search(text) : query.of('Scribble').orderBy('updatedAt', 'desc');
    const scribbles = found.limit(limit).all(['title']);
    return scribbles.map(({ id, title }) => ({ id, title, open: { type: 'OPEN_ENTITY', id } }));
  },
  flowEvents,
  services: {
    scribbles: { write: (title: string, body: string) => transact(() => create('Scribble', { title, body })) },
  },
});

declare module '@apackdev/sdk/define' {
  interface ScriptServices extends ServicesOf<typeof scribbles> {}
}
