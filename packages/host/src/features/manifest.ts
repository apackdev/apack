import type { PackManifest } from '@apackdev/sdk/framework';
import { HOST_PACK_ID } from '@apackdev/sdk/define';

/**
 * What the app says of its own features, as a pack's build says it of a pack's. It is data, which the backend registers
 * and every window has before it is connected.
 */
export const hostManifest: PackManifest = {
  id: HOST_PACK_ID,
  name: 'apack',
  // The app's own version is `getAppVersion()`; nothing installs or updates this pack by itself
  version: '0.0.0',
  textEditor: { references: { extensions: ['reference'] } },
  features: {
    application: { description: 'Choose which views are in the toolbar, and return to the one you used last.' },
    developer: {
      description: "Browse apack's data and logs.",
      surface: {
        label: 'Developer',
        icon: 'Database',
        isPinned: true,
        // For who builds or repairs something here: shown once it is asked for
        defaultVisible: false,
        page: true,
      },
    },
    help: { description: 'Browse help articles from installed packs.' },
    packs: { description: 'Manage installed packs and their update choices.' },
    secrets: { description: 'Keep API keys for model providers.' },
    settings: {
      description: 'Change settings for apack and its packs.',
      surface: { label: 'Settings', icon: 'Settings', isPinned: true, canvas: true, chrome: true },
    },
  },
};
