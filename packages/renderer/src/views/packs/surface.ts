import { defineAsyncComponent } from 'vue';
import type { PackFERegistration, SurfaceDefinition } from '@apackdev/sdk/fe';
import { HOST_PACK_ID } from '@apackdev/sdk/ids';
import { packsMachine, packsChrome, hostSurfaceDeclarations } from '@apackdev/host/fe';
import { ReferenceNode } from '@apackdev/ui/components/tiptap/extensions/reference-node';
import { Package } from 'lucide-vue-next';
import { developerSurface } from '@/views/developer/surface';
import { settingsSurface } from '@/views/settings/surface';

const packsSurface: SurfaceDefinition = {
  ...hostSurfaceDeclarations.packs,
  icon: Package,
  state: packsMachine,
  chrome: packsChrome,
  // Loaded when it is first opened, as a pack's screens are
  canvas: defineAsyncComponent(() => import('./canvas.vue')),
};

/** The app's own frontend, registered as the pack `host` like any pack's: the Packs tab */
export const hostFrontend: PackFERegistration = {
  id: HOST_PACK_ID,
  textEditor: { references: { extensions: { reference: ReferenceNode } } },
  features: {
    developer: { surface: developerSurface },
    packs: { surface: packsSurface },
    // The app's settings: the host's machine, this window's views
    settings: { surface: settingsSurface },
  },
};
