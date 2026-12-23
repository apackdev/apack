import { defineFeature, type IdOf } from '../../../../../../src/define/index.ts';
import { query } from '../../__generated__/ears.ts';
import { notesSystem } from './be/system.ts';
import { Note, ranks, relations, roles } from './entities.ts';
import { flowEvents } from './flow-events.ts';
import { settings } from './settings.ts';

export const notes = defineFeature({
  description: 'Notes',
  entities: { Note },
  relations,
  roles,
  ranks,
  settings,
  flowEvents,
  views: {
    byId: ({ id }: { id: IdOf<'Note'> }) => query.ids(id).pickOne() ?? null,
    list: () => query('Note').pickAll(),
  },
  system: notesSystem,
  surface: { label: 'Notes', icon: 'Notebook', state: './fe/state.ts', canvas: './fe/canvas.vue' },
});
