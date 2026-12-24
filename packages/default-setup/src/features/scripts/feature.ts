import { defineFeature } from '@apackdev/sdk/define';
import { add, change, duplicate, exportTo, importFiles, remove, renameCategory, run } from './commands.ts';
import { Script } from './entities.ts';
import { palette, search } from './offers.ts';
import { data, scripts as scriptsService } from './services.ts';
import { settings } from './settings.ts';
import { all, byId } from './views.ts';

export const scripts = defineFeature({
  description: 'Actions that flows run, and prompts that models are asked.',
  entities: { Script },
  settings,
  views: { all, byId },
  commands: { add, change, duplicate, remove, renameCategory, run, importFiles, exportTo },
  search,
  services: { data, scripts: scriptsService },
  surface: {
    label: 'Scripts',
    icon: 'SquareFunction',
    page: './page.vue',
    opens: ['Script'],
    palette,
    defaultVisible: false,
    isPinned: true,
  },
});
