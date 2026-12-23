import { notify, type SurfaceDefinition } from '@apackdev/sdk/fe';
import { createSettingsMachine, settingsChrome, hostSurfaceDeclarations } from '@apackdev/host/fe';
import { Settings } from 'lucide-vue-next';
import canvas from './canvas/index.vue';
import { resetApp } from '@/runtime/settings';

/**
 * The Settings surface: the host's machine over this window's acts. Starting the app over after a reset and telling
 * the user one failed are the window's, so the machine asks for them rather than reaching a browser global.
 */
export const settingsSurface: SurfaceDefinition = {
  ...hostSurfaceDeclarations.settings,
  icon: Settings,
  chrome: settingsChrome,
  state: createSettingsMachine({
    reset: resetApp,
    restart: () => {
      const app = window.electronAPI?.apiStatus;
      if (app?.relaunch) void app.relaunch();
      else if (app?.reload) void app.reload();
      // Not `window.location.reload()`, which was here and cannot work: the app blocks renderer-initiated
      // navigation (`BlockNotAllowedOrigins`, packages/main), so that call returns having done nothing and
      // leaves the user looking at the data from before the reset, believing the app restarted.
      else notify({ kind: 'warning', title: 'Restart apack to finish', text: 'This window could not restart itself.' });
    },
    report: (message) => notify({ kind: 'error', title: message }),
  }),
  canvas,
};
