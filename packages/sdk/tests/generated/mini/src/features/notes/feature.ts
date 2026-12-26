import { defineFeature, type IdOf } from '../../../../../../src/define/index.ts';
import { get, query } from '../../__generated__/ears.ts';
import { notesSystem } from './be/system.ts';
import { Note, relations } from './entities.ts';
import { flowEvents } from './flow-events.ts';
import { settings } from './settings.ts';

export const notes = defineFeature({
  description: 'Notes',
  entities: { Note },
  relations,
  settings,
  flowEvents,
  views: {
    byId: ({ id }: { id: IdOf<'Note'> }) => get(id),
    list: () => query.of('Note').all(),
  },
  system: notesSystem,
  surface: { label: 'Notes', icon: 'Notebook', state: './fe/state.ts', canvas: './fe/canvas.vue' },
});
