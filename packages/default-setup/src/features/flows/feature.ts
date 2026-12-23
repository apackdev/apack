import { defineFeature } from '@apackdev/sdk/define';
import { steps } from '../../extensions/steps/steps.ts';
import { flowsSystem } from './be/system.ts';
import { flowViews } from './be/views.ts';
import { settings } from './settings.ts';

export const flows = defineFeature({
  description: 'Build and manage flows of connected steps.',
  settings,
  settingsForm: './fe/settings.vue',
  views: flowViews,
  system: flowsSystem,
  surface: {
    label: 'Flows',
    icon: 'Network',
    defaultVisible: false,
    isPinned: true,
    state: './fe/state.ts',
    canvas: './fe/canvas/flow-canvas.vue',
    chrome: './fe/chrome.ts',
    opens: ['Flow'],
  },
  steps,
});
