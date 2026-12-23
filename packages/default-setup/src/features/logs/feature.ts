import { defineFeature } from '@apackdev/sdk/define';
import { logsSystem } from './be/system.ts';
import { settings } from './settings.ts';

export const logs = defineFeature({
  description: 'Inspect app logs and diagnostic events.',
  settings,
  settingsForm: './fe/settings.vue',
  system: logsSystem,
  surface: {
    label: 'Logs',
    icon: 'Bug',
    defaultVisible: false,
    isPinned: true,
    state: './fe/state.ts',
    canvas: './fe/canvas.vue',
  },
});
