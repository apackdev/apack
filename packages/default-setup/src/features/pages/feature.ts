import { defineFeature, type ServicesOf } from '@apackdev/sdk/define';
import { commands } from './commands.ts';
import { Document, PackPages, PAGE_REFERENCE, PageTree, relations } from './entities.ts';
import { fileCommands } from './files.ts';
import { importExportCommands } from './import-export.ts';
import { palette, search } from './offers.ts';
import { packPageCommands } from './pack-pages.ts';
import { projections } from './projections.ts';
import { pagesService } from './service.ts';
import { settings } from './settings.ts';
import { pagesSystem } from './system.ts';
import { views } from './views.ts';

export const pages = defineFeature({
  description: 'Write pages in a tree of your own, with tasks, slash commands and folders on disk among them.',
  designation: 'pages',
  entities: { Document, PageTree, PackPages },
  relations,
  settings,
  settingsLayout: [
    { fields: ['tasksAt'] },
    { title: 'Tags', component: './fe/TagList.vue' },
    { title: 'Import and export', component: './fe/Transfers.vue' },
  ],
  views,
  commands: { ...commands, ...fileCommands, ...importExportCommands, ...packPageCommands },
  search,
  projections,
  services: { pages: pagesService },
  system: pagesSystem,
  references: {
    types: {
      [PAGE_REFERENCE]: {
        category: 'pages',
        icon: 'FileText',
        svgElements: [
          ['path', { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z' }],
          ['path', { d: 'M14 2v4a2 2 0 0 0 2 2h4' }],
          ['path', { d: 'M10 9H8' }],
          ['path', { d: 'M16 13H8' }],
          ['path', { d: 'M16 17H8' }],
        ],
      },
    },
    categories: { pages: { label: 'Pages', icon: 'NotebookText', useItems: './fe/references.ts' } },
  },
  surface: { label: 'Pages', icon: 'NotebookText', page: './page.vue', opens: ['Document'], defaultVisible: false, palette },
});

declare module '@apackdev/sdk/define' {
  interface ScriptServices extends ServicesOf<typeof pages> {}
}
