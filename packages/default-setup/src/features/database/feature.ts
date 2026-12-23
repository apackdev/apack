import { defineFeature } from '@apackdev/sdk/define';
import { databaseService } from './be/services/database.ts';
import { databaseSystem } from './be/system.ts';
import { databaseViews } from './be/views.ts';
import { settings } from './settings.ts';

export const database = defineFeature({
  description: 'Inspect and query stored entities, attributes and relations.',
  settings,
  settingsForm: './fe/settings.vue',
  views: databaseViews,
  system: databaseSystem,
  surface: {
    label: 'Database',
    icon: 'Database',
    defaultVisible: false,
    isPinned: true,
    state: './fe/state.ts',
    canvas: './fe/canvas.vue',
    chrome: './fe/chrome.ts',
  },
  services: { database: databaseService },
});
