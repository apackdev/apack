// A pack that ships its own copy of `@apackdev/ui`, and draws a settings group with a form of its own.
import { definePack } from '@apackdev/sdk/define';
import { scribbles } from './src/features/scribbles/feature.ts';
import { noteTheDay } from './src/flows/note-the-day.ts';
import { writeScribble } from './src/scripts/write-scribble.ts';
import { assistant } from './src/settings.ts';

export default definePack({
  id: 'bundled-ui-fixture',
  name: 'Bundled UI Fixture',
  hostVersion: '>=0.3.0',
  features: { scribbles },
  scripts: [writeScribble],
  flows: [noteTheDay],
  settings: { assistant: { title: 'Scribbles Assistant', fields: assistant, form: './src/extensions/settings/assistant.vue' } },
  build: { bundleUi: true },
});
