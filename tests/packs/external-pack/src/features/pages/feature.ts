import { defineFeature } from '@apackdev/sdk/define';
import { settings } from './settings.ts';

export const pages = defineFeature({
  description: "A surface with the name of another pack's.",
  settings,
  surface: {
    label: 'Fixture Pages',
    icon: 'NotebookText',
    state: './fe/state.ts',
    canvas: './fe/canvas/list.vue',
  },
});
