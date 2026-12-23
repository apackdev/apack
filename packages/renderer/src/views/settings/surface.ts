import type { SurfaceDefinition } from '@apackdev/sdk/fe';
import { createSettingsMachine, settingsChrome, hostSurfaceDeclarations } from '@apackdev/host/fe';
import { Settings } from 'lucide-vue-next';
import canvas from './canvas/index.vue';

const report = (message: string) => window.alert(message);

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
      // Not `window.location.reload()`: the app blocks a navigation the window starts (`BlockNotAllowedOrigins`,
      // packages/main), so that would do nothing and leave the user looking at the data from before the reset
      else report('Restart apack to finish: this window could not restart itself.');
    },
    report,
  }),
  canvas,
};
