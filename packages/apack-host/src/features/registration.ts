// The app's own features, registered as the pack `host` like any pack, so that everything which finds a pack's system,
// commands and views finds the app's.
import type { PackFeature, PackFeatureSystem, PackRegistration } from '@apackdev/sdk/framework';
import { getPackHelp, onPackCatalogChanged } from '@apackdev/sdk/framework';
import { HOST_PACK_ID } from '@apackdev/sdk/ids';
import { _settingsAdmin } from '@apackdev/sdk/services';
import { appState } from '../app-state/index.ts';
import { secretsSnapshot, secretsStore } from '../secrets/index.ts';
import { hostView } from '../views/index.ts';
import { applicationCommands } from './application/be/commands.ts';
import { hostEventContracts } from './event-contracts.ts';
import { secretsCommands } from './secrets/be/commands.ts';
import type { SettingsView } from './settings/asks.ts';
import { settingsCommands } from './settings/be/commands.ts';
import { createDataFeature } from './settings/be/data.ts';

const settings = (): SettingsView => {
  const recovery = _settingsAdmin().getRecovery();
  return recovery ? { recovery } : { snapshot: _settingsAdmin().getSnapshot() };
};

/** The host's registration. What runs over the app's packs is given by whoever has them: a test of packs may have none */
export function hostRegistration({
  application,
  developer,
  packs,
}: {
  application?: PackFeatureSystem;
  developer?: Pick<PackFeature, 'commands' | 'views'>;
  packs?: Pick<PackFeature, 'commands' | 'views'>;
} = {}): PackRegistration {
  const data = createDataFeature();
  return {
    id: HOST_PACK_ID,
    features: {
      application: {
        ...(application && { system: application }),
        commands: applicationCommands,
        views: { uses: () => appState.get().uses },
        surface: hostEventContracts.application.surface,
      },
      developer: { ...developer, surface: hostEventContracts.developer.surface },
      help: { views: { catalog: hostView(getPackHelp, onPackCatalogChanged) } },
      packs: { ...packs, surface: hostEventContracts.packs.surface },
      secrets: { commands: secretsCommands, views: { stored: hostView(secretsSnapshot, (listener) => secretsStore.onChange(listener)) } },
      settings: {
        commands: { ...settingsCommands, ...data.commands },
        views: { snapshot: hostView(settings, (listener) => _settingsAdmin().onChange(listener)), ...data.views },
        surface: hostEventContracts.settings.surface,
      },
    },
  };
}
