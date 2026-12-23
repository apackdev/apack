import { defineFeature } from '@apackdev/sdk/define';
import { commands } from './commands.ts';
import { Document, PackPages, PageTree, relations } from './entities.ts';
import { projections } from './projections.ts';
import { settings } from './settings.ts';
import { views } from './views.ts';

export const pages = defineFeature({
  description: 'Write pages in a tree of your own, with tasks, slash commands and folders on disk among them.',
  entities: { Document, PageTree, PackPages },
  relations,
  settings,
  views,
  commands,
  projections,
  surface: { label: 'Pages', icon: 'NotebookText', page: './page.vue', opens: ['Document'], defaultVisible: false },
});
