import { defineFeature } from '@apackdev/sdk/define';

export const scribbles = defineFeature({
  description: 'Write in an editor the pack ships itself.',
  surface: { label: 'Scribbles', icon: 'NotebookPen', page: './page.vue' },
});
