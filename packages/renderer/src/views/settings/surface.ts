import { defineAsyncComponent } from 'vue';
import type { SurfaceDefinition } from '@apackdev/sdk/fe';
import { settingsMachine, settingsChrome, hostSurfaceDeclarations } from '@apackdev/host/fe';
import { Settings } from 'lucide-vue-next';

/** The Settings surface: the host's machine and the view of it */
export const settingsSurface: SurfaceDefinition = {
  ...hostSurfaceDeclarations.settings,
  icon: Settings,
  chrome: settingsChrome,
  state: settingsMachine,
  // Loaded when it is first opened, as a pack's screens are
  canvas: defineAsyncComponent(() => import('./canvas.vue')),
};
