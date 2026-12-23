import { defineFeature } from '@apackdev/sdk/define';
import { actionService } from './be/services/action.ts';
import { actionsSystem } from './be/system.ts';
import { actionViews } from './be/views.ts';
import { settings } from './settings.ts';

export const actions = defineFeature({
  description: 'Manage reusable executable actions.',
  settings,
  settingsForm: './fe/settings.vue',
  views: actionViews,
  system: actionsSystem,
  surface: {
    label: 'Actions',
    icon: 'Play',
    defaultVisible: false,
    isPinned: true,
    state: './fe/state.ts',
    canvas: './fe/canvas.vue',
    chrome: './fe/chrome.ts',
    opens: ['Action'],
  },
  services: { action: actionService },
});
