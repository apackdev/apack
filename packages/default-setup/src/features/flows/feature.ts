import { defineFeature, type ServicesOf } from '@apackdev/sdk/define';
import { add, duplicate, exportTo, importFiles, remove, rename, save, setEnabled } from '#features/flows/commands.ts';
import { Flow } from './entities.ts';
import { flowEvents } from './flow-events.ts';
import { attention, search } from '#features/flows/offers.ts';
import { lastEvent, lastRuns, run, runs } from '#features/flows/run/history.ts';
import { flows as flowsService } from '#features/flows/services.ts';
import { all, byId, catalog } from '#features/flows/views.ts';
import { flowsSystem } from './be/system.ts';
import { settings } from './settings.ts';

export const flows = defineFeature({
  description: 'Steps the app takes by itself: when something happens, on a schedule, or when you say so',
  designation: 'flows',
  entities: { Flow },
  settings,
  flowEvents,
  views: { all, byId, catalog, runs, run, lastRuns, lastEvent },
  commands: { add, save, rename, setEnabled, duplicate, remove, importFiles, exportTo },
  system: flowsSystem,
  attention,
  search,
  services: { flows: flowsService },
  surface: { label: 'Flows', icon: 'Workflow', page: './page.vue', opens: ['Flow'] },
});

declare module '@apackdev/sdk/define' {
  interface ScriptServices extends ServicesOf<typeof flows> {}
}
