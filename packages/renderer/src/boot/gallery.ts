// The start of `gallery.html`: every component of the kit in each of its variants, over made-up data and with no app
// behind it. The dev server has the page, and so has a checkout's build. A packaged app hasn't (`vite.config.ts`).
import { createApp } from 'vue';
import { state, system } from '@apackdev/state';
import { HOST } from '@apackdev/host/fe';
import { fakeSettings, startFeTestRuntime } from '@apackdev/sdk/testing/fe';
import '@apackdev/ui/tokens.css';
import '../style.css';
import './monaco.ts';
import { windowPrompts } from '@/runtime/prompts';
import Gallery from '@/views/gallery/Gallery.vue';

/** What a field that records a shortcut takes for the app's shell: one with no surfaces, and no shortcuts to hold back */
const shell = state<
  {
    data: { surfaceIds: string[]; activeSurfaceId: string; surfaceVisibility: object; commands: unknown[]; panelSizes: object };
    states: { running: object };
  },
  { type: 'HOTKEYS_RECORDING_START' } | { type: 'HOTKEYS_RECORDING_END' }
>()({
  initial: 'running',
  data: { surfaceIds: [], activeSurfaceId: '', surfaceVisibility: {}, commands: [], panelSizes: {} },
  states: { running: {} },
});

const stateSystem = system({ side: 'window' });
stateSystem.start(HOST.application, shell);

startFeTestRuntime({
  stateSystem,
  prompts: windowPrompts,
  settings: fakeSettings({
    app: {
      projects: [
        { id: 'apack', name: 'apack', directories: ['/Users/sam/Projects/apack'] },
        { id: 'garden', name: 'Garden', directories: ['/Users/sam/Projects/garden', '/Users/sam/Projects/shed'] },
      ],
    },
  }),
});

createApp(Gallery).mount('#app');
