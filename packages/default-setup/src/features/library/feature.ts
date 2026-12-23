import { defineFeature } from '@apackdev/sdk/define';
import { libraryService } from './be/services/library.ts';
import { librarySystem } from './be/system.ts';
import { libraryViews } from './be/views.ts';
import { settings } from './settings.ts';

export const library = defineFeature({
  description: 'Organize documents and collections.',
  settings,
  settingsForm: './fe/settings.vue',
  views: libraryViews,
  system: librarySystem,
  surface: {
    label: 'Library',
    icon: 'Library',
    defaultVisible: false,
    isPinned: true,
    state: './fe/state.ts',
    canvas: './fe/canvas.vue',
    panel: './fe/panel.vue',
    chrome: './fe/chrome.ts',
    opens: ['Document', 'Collection'],
  },
  services: { library: libraryService },
  references: {
    types: {
      document: {
        category: 'documents',
        icon: 'Library',
        svgElements: [
          ['path', { d: 'm16 6 4 14' }],
          ['path', { d: 'M12 6v14' }],
          ['path', { d: 'M8 8v12' }],
          ['path', { d: 'M4 4v16' }],
        ],
      },
      folder: {
        category: 'documents',
        icon: 'Folder',
        svgElements: [
          [
            'path',
            {
              d: 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z',
            },
          ],
        ],
      },
    },
    categories: { documents: { label: 'Library', icon: 'Library', useItems: './fe/references.ts' } },
  },
});
