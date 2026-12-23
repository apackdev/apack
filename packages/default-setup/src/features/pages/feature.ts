import { defineFeature } from '@apackdev/sdk/define';
import { commands } from './commands.ts';
import { Document, PackPages, PageTree, relations } from './entities.ts';
import { fileCommands } from './files.ts';
import { importExportCommands } from './import-export.ts';
import { projections } from './projections.ts';
import { pagesService } from './service.ts';
import { settings } from './settings.ts';
import { pagesSystem } from './system.ts';
import { views } from './views.ts';

export const pages = defineFeature({
  description: 'Write pages in a tree of your own, with tasks, slash commands and folders on disk among them.',
  entities: { Document, PageTree, PackPages },
  relations,
  settings,
  views,
  commands: { ...commands, ...fileCommands, ...importExportCommands },
  projections,
  services: { pages: pagesService },
  system: pagesSystem,
  surface: { label: 'Pages', icon: 'NotebookText', page: './page.vue', opens: ['Document'], defaultVisible: false },
});
