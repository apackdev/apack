import { defineFeature } from '@apackdev/sdk/define';
import { brainSystem } from './be/system.ts';
import { settings } from './settings.ts';

export const brain = defineFeature({
  description: 'Execute flows and coordinate their running steps.',
  settings,
  settingsForm: './fe/settings.vue',
  system: brainSystem,
  surface: {
    label: 'Brain',
    icon: 'Brain',
    defaultVisible: false,
    isPinned: true,
    state: './fe/state.ts',
    canvas: './fe/canvas.vue',
    panel: './fe/panel.vue',
    chrome: './fe/chrome.ts',
    fallbackPanel: { label: 'Inspect Mode', toggle: { type: 'TOGGLE_INSPECT' }, isShown: './fe/fallback-panel.ts' },
  },
  designation: 'brain',
});
