import type { PackFERegistration } from '@apackdev/sdk/fe';
import { HOST_PACK_ID } from '@apackdev/sdk/ids';
import { ReferenceNode } from '@apackdev/ui/components/tiptap/extensions/reference-node';
import { developerSurface } from '@/views/developer/surface';
import { settingsSurface } from '@/views/settings/surface';

/** The app's own frontend, registered as the pack `host` like any pack's */
export const hostFrontend: PackFERegistration = {
  id: HOST_PACK_ID,
  textEditor: { references: { extensions: { reference: ReferenceNode } } },
  features: {
    developer: { surface: developerSurface },
    settings: { surface: settingsSurface },
  },
};
