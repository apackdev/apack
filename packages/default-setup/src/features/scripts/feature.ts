import { defineFeature, type ServicesOf } from '@apackdev/sdk/define';
import { add, change, duplicate, exportTo, importFiles, remove, renameCategory, run } from './commands.ts';
import { Script } from './entities.ts';
import { findScripts } from './find.ts';
import { searchHits } from './model/search.ts';
import { data, scripts as scriptsService } from './services.ts';
import { settings } from './settings.ts';
import { all, byId } from './views.ts';

export const scripts = defineFeature({
  description: 'Actions that flows run, and prompts that models are asked',
  entities: { Script },
  settings,
  views: { all, byId },
  commands: { add, change, duplicate, remove, renameCategory, run, importFiles, exportTo },
  search: (args) => searchHits(findScripts(), args, 'Script'),
  services: { data, scripts: scriptsService },
  surface: { label: 'Scripts', icon: 'SquareFunction', page: './page.vue', opens: ['Script'] },
});

declare module '@apackdev/sdk/define' {
  interface ScriptServices extends ServicesOf<typeof scripts> {}
}
