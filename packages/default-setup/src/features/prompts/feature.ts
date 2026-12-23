import { defineFeature } from '@apackdev/sdk/define';
import { promptService } from './be/services/prompt.ts';
import { promptsSystem } from './be/system.ts';
import { promptViews } from './be/views.ts';
import { settings } from './settings.ts';

export const prompts = defineFeature({
  description: 'Manage reusable prompt templates.',
  settings,
  settingsForm: './fe/settings.vue',
  views: promptViews,
  system: promptsSystem,
  surface: {
    label: 'Prompts',
    icon: 'Sparkle',
    defaultVisible: false,
    isPinned: true,
    state: './fe/state.ts',
    canvas: './fe/canvas.vue',
    chrome: './fe/chrome.ts',
    opens: ['Prompt'],
  },
  services: { prompt: promptService },
});
