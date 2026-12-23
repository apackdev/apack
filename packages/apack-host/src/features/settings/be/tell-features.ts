// Tells each feature's system its settings when they change, whatever changed them: a setting, the settings replaced
// or reset, a pack whose defaults came or went. A feature's surface is told by its window, which follows the settings.
import { untypedTell } from '@apackdev/sdk/events';
import { splitRef } from '@apackdev/sdk/ids';
import { _settingsAdmin } from '@apackdev/sdk/services';
import { detectAllArrayChanges } from '@apackdev/sdk/utils/pure';

const featureSettings = (): Record<string, unknown> => (_settingsAdmin().getRecovery() ? {} : _settingsAdmin().getAll().features);

/** Starts telling them, from the settings as they are now; returns what stops it */
export function tellFeaturesTheirSettings(): () => void {
  let told = featureSettings();
  let replacing = false;
  const tell = (feature: string, settings: unknown, changes: ReturnType<typeof detectAllArrayChanges> | null) => {
    if (splitRef(feature)) untypedTell(feature, { type: 'FEATURE_SETTINGS_UPDATED', settings: settings ?? {}, changes });
  };
  return _settingsAdmin().onChange((change) => {
    if (change === 'replacing') replacing = true;
    // Migrations write through the store while a backup is imported: what they changed came in with the data
    if (replacing && change !== 'replaced') return;
    const now = featureSettings();
    if (change === 'replaced') {
      // The data changed with the settings, so what they changed is not said: a feature that acted on it (a tag renamed,
      // a mode removed) would rewrite rows that are already gone
      replacing = false;
      for (const [feature, settings] of Object.entries(now)) tell(feature, settings, null);
    } else {
      for (const feature of new Set([...Object.keys(told), ...Object.keys(now)])) {
        const [before, after] = [told[feature], now[feature]];
        if (JSON.stringify(before) !== JSON.stringify(after)) tell(feature, after, detectAllArrayChanges(before ?? {}, after ?? {}));
      }
    }
    told = now;
  });
}
