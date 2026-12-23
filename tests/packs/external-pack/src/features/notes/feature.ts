import { defineFeature } from '@apackdev/sdk/define';
import { settings } from './settings.ts';

export const notes = defineFeature({
  description: 'Write, organize and export notes.',
  settings,
  surface: {
    label: 'Fixture Notes',
    icon: 'NotebookPen',
    state: './fe/state.ts',
    canvas: './fe/canvas/list.vue',
  },
});
