// The app's own features, registered as the pack `host` like any pack, so that everything which finds a pack's system,
// commands and views finds the app's.
import { getPackHelp, onPackCatalogChanged, type PackFeature } from '@apackdev/sdk/framework';
import { _settingsAdmin } from '@apackdev/sdk/services';
import { appState } from '../app-state/index.ts';
import type { LoadedPack } from '../packs/registry.ts';
import { secretsSnapshot, secretsStore } from '../secrets/index.ts';
import { hostView } from '../views/index.ts';
import { applicationCommands } from './application/be/commands.ts';
import { hostManifest } from './manifest.ts';
import { secretsCommands } from './secrets/be/commands.ts';
import type { SettingsView } from './settings/asks.ts';
import { settingsCommands } from './settings/be/commands.ts';
import { createDataFeature } from './settings/be/data.ts';

const settings = (): SettingsView => {
  const recovery = _settingsAdmin().getRecovery();
  return recovery ? { recovery } : { snapshot: _settingsAdmin().getSnapshot() };
};

/** The pack `host`. What runs over the app's packs is given by whoever has them: a test of packs may have none */
export function hostPack({
  application,
  developer,
  packs,
  undoneRestore,
}: {
  application?: PackFeature['system'];
  developer?: Pick<PackFeature, 'commands' | 'views'>;
  packs?: Pick<PackFeature, 'commands' | 'views'>;
  /** The restore that this start of the app found cut short and undid, which the person who asked for it hasn't heard of */
  undoneRestore?: { backup: string };
} = {}): LoadedPack {
  const data = createDataFeature(undoneRestore);
  return {
    manifest: hostManifest,
    registration: {
      id: hostManifest.id,
      features: {
        application: {
          ...(application && { system: application }),
          commands: applicationCommands,
          views: { uses: () => appState.get().uses },
          // The shell of a window is sent to as any surface is, though it is no tab, so the manifest has none
          surface: true,
        },
        developer: { ...developer, surface: true },
        help: { views: { catalog: hostView(getPackHelp, onPackCatalogChanged) } },
        packs: { ...packs },
        secrets: {
          commands: secretsCommands,
          views: { stored: hostView(secretsSnapshot, (listener) => secretsStore.onChange(listener)) },
        },
        settings: {
          commands: { ...settingsCommands, ...data.commands },
          views: { snapshot: hostView(settings, (listener) => _settingsAdmin().onChange(listener)), ...data.views },
          surface: true,
        },
      },
    },
  };
}
