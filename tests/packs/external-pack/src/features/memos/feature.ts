import { defineFeature, type ServicesOf } from '@apackdev/sdk/define';
import { artifacts } from '../../extensions/artifacts/artifacts.ts';
import { blocks } from '../../extensions/blocks/blocks.ts';
import { memoQueries } from './be/repository.ts';
import { memoStamp } from './be/stamp-service.ts';
import { memosSystem } from './be/system.ts';
import { Memo } from './entities.ts';
import { flowEvents } from './flow-events.ts';
import { settings } from './settings.ts';
import { stamp } from './steps/stamp.ts';

export const memos = defineFeature({
  description: 'Write memos, and have flows write them.',
  entities: { Memo },
  settings,
  settingsForm: './fe/settings.vue',
  views: { all: () => memoQueries.all() },
  system: memosSystem,
  surface: {
    label: 'Memos',
    icon: 'StickyNote',
    defaultVisible: false,
    state: './fe/state.ts',
    canvas: './fe/canvas/list.vue',
    opens: ['Memo'],
  },
  services: { memoStamp },
  references: {
    types: {
      memo: {
        category: 'memos',
        icon: 'StickyNote',
        svgElements: [['rect', { x: '3', y: '3', width: '18', height: '18', rx: '2' }]],
      },
    },
    categories: { memos: { label: 'Memos', icon: 'StickyNote', useItems: './fe/references.ts' } },
  },
  flowEvents,
  steps: { stamp },
  artifacts,
  blocks,
});

declare module '@apackdev/sdk/define' {
  interface ScriptServices extends ServicesOf<typeof memos> {}
}
