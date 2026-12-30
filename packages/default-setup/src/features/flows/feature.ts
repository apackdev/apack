import { defineFeature } from '@apackdev/sdk/define';
import { add, duplicate, exportTo, importFiles, remove, rename, save, setEnabled } from '#features/flows/commands.ts';
import { Flow } from './entities.ts';
import { flowEvents } from './flow-events.ts';
import { attention, palette, search, underWay } from '#features/flows/offers.ts';
import { eventToTry, lastRuns, run, runs } from '#features/flows/run/history.ts';
import { flows as flowsService } from '#features/flows/services.ts';
import { all, byId, catalog } from '#features/flows/views.ts';
import { flowsSystem, runNow } from './be/system.ts';
import { settings } from './settings.ts';

export const flows = defineFeature({
  description: 'Automate steps that run when something happens, on a schedule, or when you start them.',
  designation: 'flows',
  entities: { Flow },
  settings,
  flowEvents,
  views: { all, byId, catalog, runs, run, lastRuns, eventToTry },
  commands: { add, save, rename, setEnabled, duplicate, remove, importFiles, exportTo, runNow },
  system: flowsSystem,
  attention,
  underWay,
  search,
  services: { flows: flowsService },
  surface: { label: 'Flows', icon: 'Workflow', page: './page.vue', opens: ['Flow'], palette, defaultVisible: false, isPinned: true },
});
