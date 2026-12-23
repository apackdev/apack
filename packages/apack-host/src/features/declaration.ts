import { HOST_PACK_ID } from '@apackdev/sdk/ids';
import type { NativePackDeclaration, SurfaceDeclaration } from '@apackdev/sdk/framework';
import { hostEventContracts } from './event-contracts.ts';

/** Host declarations exist before any host system is constructed or registered. */
export const hostSurfaceDeclarations = {
  packs: {
    label: 'Packs',
    icon: 'Package',
    isPinned: true,
    state: '@apackdev/host/fe#packsMachine',
    chrome: '@apackdev/host/fe#packsChrome',
    canvas: 'packages/renderer/src/views/packs/canvas.vue',
  },
  settings: {
    label: 'Settings',
    icon: 'Settings',
    isPinned: true,
    state: '@apackdev/host/fe#createSettingsMachine',
    chrome: '@apackdev/host/fe#settingsChrome',
    canvas: 'packages/renderer/src/views/settings/canvas/index.vue',
  },
} satisfies Record<string, SurfaceDeclaration>;

export const hostDeclaration: NativePackDeclaration = {
  id: HOST_PACK_ID,
  eventContracts: hostEventContracts,
  textEditor: {
    references: {
      extensions: {
        reference: '@apackdev/ui/components/tiptap/reference-node#ReferenceNode',
      },
    },
  },
  features: {
    application: { description: 'Manage sidebar visibility and the last active surface.' },
    developer: { description: "Look through the app's data and its logs." },
    help: { description: 'Browse help articles from installed packs.' },
    packs: { description: 'Manage installed packs and their update choices.', surface: hostSurfaceDeclarations.packs },
    secrets: { description: 'Keep API keys for model providers.' },
    settings: { description: 'Edit app, pack and feature preferences.', surface: hostSurfaceDeclarations.settings },
  },
};
