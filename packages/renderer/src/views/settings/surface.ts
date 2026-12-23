import { notify, type SurfaceDefinition } from '@apackdev/sdk/fe';
import { createSettingsMachine, settingsChrome, hostSurfaceDeclarations } from '@apackdev/host/fe';
import { Settings } from 'lucide-vue-next';
import canvas from './canvas/index.vue';

/** The Settings surface: the host's machine over what only a window can do */
export const settingsSurface: SurfaceDefinition = {
  ...hostSurfaceDeclarations.settings,
  icon: Settings,
  chrome: settingsChrome,
  state: createSettingsMachine({
    restart: () => {
      const app = window.electronAPI?.apiStatus;
      if (app?.relaunch) void app.relaunch();
      else if (app?.reload) void app.reload();
      // Not `window.location.reload()`: the app blocks a navigation the window starts (`guardAppPages`, packages/main),
      // so that would do nothing and leave the user looking at the data from before the reset
      else notify({ kind: 'warning', title: 'Restart apack to finish', text: 'This window could not restart itself.' });
    },
    report: (message) => notify({ kind: 'error', title: message }),
  }),
  canvas,
};
