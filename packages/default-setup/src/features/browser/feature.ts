import { defineFeature } from '@apackdev/sdk/define';
import { browserCommands } from './be/commands.ts';
import { browserViews } from './be/views.ts';
import { BrowserBookmark, BrowserGroup, BrowserTab, BrowserVisit } from './entities.ts';
import { settings } from './settings.ts';

export const browser = defineFeature({
  description: 'Browse web pages and manage tabs and bookmarks.',
  entities: { BrowserTab, BrowserGroup, BrowserBookmark, BrowserVisit },
  settings,
  settingsForm: './fe/settings.vue',
  views: browserViews,
  commands: browserCommands,
  surface: {
    label: 'Browser',
    icon: 'Globe',
    defaultVisible: false,
    isPinned: false,
    state: './fe/state.ts',
    canvas: './fe/canvas.vue',
  },
  designation: 'browser',
});
