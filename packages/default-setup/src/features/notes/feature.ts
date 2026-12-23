import { defineFeature } from '@apackdev/sdk/define';
import { noteProjections } from './be/projections.ts';
import { notesSystem } from './be/system.ts';
import { noteViews } from './be/views.ts';
import { Note, relations } from './entities.ts';
import { settings } from './settings.ts';

export const notes = defineFeature({
  description: 'Write, organize and export notes.',
  entities: { Note },
  relations,
  settings,
  settingsForm: './fe/settings.vue',
  views: noteViews,
  system: notesSystem,
  surface: {
    label: 'Notes',
    icon: 'NotebookText',
    defaultVisible: false,
    state: './fe/state.ts',
    canvas: './fe/canvas.vue',
    panel: './fe/panel.vue',
    chrome: './fe/chrome.ts',
    opens: ['Note'],
  },
  projections: noteProjections,
  references: {
    types: {
      note: {
        category: 'notes',
        icon: 'NotebookText',
        svgElements: [
          ['path', { d: 'M2 6h4' }],
          ['path', { d: 'M2 10h4' }],
          ['path', { d: 'M2 14h4' }],
          ['path', { d: 'M2 18h4' }],
          ['rect', { width: '16', height: '20', x: '4', y: '2', rx: '2' }],
          ['path', { d: 'M9.5 8h5' }],
          ['path', { d: 'M9.5 12H16' }],
          ['path', { d: 'M9.5 16H14' }],
        ],
      },
      task: {
        category: 'notes',
        icon: 'CircleCheck',
        svgElements: [
          ['circle', { cx: '12', cy: '12', r: '10' }],
          ['path', { d: 'm9 12 2 2 4-4' }],
        ],
      },
      tasklist: {
        category: 'notes',
        icon: 'ListChecks',
        svgElements: [
          ['path', { d: 'm3 17 2 2 4-4' }],
          ['path', { d: 'm3 7 2 2 4-4' }],
          ['path', { d: 'M13 6h8' }],
          ['path', { d: 'M13 12h8' }],
          ['path', { d: 'M13 18h8' }],
        ],
      },
    },
    categories: { notes: { label: 'Notes', icon: 'NotebookText', useItems: './fe/references.ts' } },
  },
});
