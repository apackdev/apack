import { defineAsyncComponent } from 'vue';
import { hostManifest, settingsChrome, settingsMachine } from '@apackdev/host/fe';
import { frontendRegistrationOf } from '@apackdev/sdk/fe';
import { ReferenceNode } from '@apackdev/ui/components/tiptap/extensions/reference-node';
import { Database, Settings } from 'lucide-vue-next';

/** The app's own frontend: what its manifest says, with the modules a pack's bundle would have. A page is loaded once it is first opened */
export const hostFrontend = frontendRegistrationOf(hostManifest, {
  id: hostManifest.id,
  icons: { Database, Settings },
  textEditor: { references: { extensions: { reference: ReferenceNode } } },
  features: {
    developer: { surface: { page: defineAsyncComponent(() => import('./developer/page.vue')) } },
    settings: {
      surface: {
        state: settingsMachine,
        chrome: settingsChrome,
        canvas: defineAsyncComponent(() => import('./settings/canvas.vue')),
      },
    },
  },
});
