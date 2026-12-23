import { defineFeature } from '@apackdev/sdk/define';
import { settings } from './settings.ts';

export const faults = defineFeature({
  description: 'Exercise host containment of failing pack panes and forms.',
  settings,
  settingsForm: './form.vue',
  surface: {
    label: 'Fault fixture',
    icon: 'TriangleAlert',
    defaultVisible: false,
    state: './state.ts',
    canvas: './Pane.vue',
    panel: './Pane.vue',
  },
});
