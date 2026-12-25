// This window's settings, held from before the shell and any pack frontend start.
import { getCurrentScope, onScopeDispose, readonly, shallowRef } from 'vue';
import { createWindowSettings, HOST, type AskSettings } from '@apackdev/host/fe';
import { _askOver } from '@apackdev/sdk/events';
import { followHost } from '@/runtime/followed';
import { windowTransport } from '@/transport';

export const windowSettings = createWindowSettings(followHost(HOST.settings, 'snapshot'), ((name, args) =>
  _askOver(windowTransport, HOST.settings, name, args)) as AskSettings);
export const settingsPort = windowSettings.port;

/** Follows what `read` answers of the settings for as long as the calling scope runs */
function followSettings<T>(read: () => T) {
  if (!getCurrentScope()) throw new Error('The settings are followed in a component or an effect scope');
  const current = shallowRef(read());
  onScopeDispose(
    settingsPort.subscribe(() => {
      current.value = read();
    }),
  );
  return readonly(current);
}

/** Every setting, as the host's own forms show them */
export const useWindowSettingsSnapshot = () => followSettings(windowSettings.getSnapshot);

/** Whether a feature has settings of its own, by its ref: only then there is a page of them to lead to */
export function useHasSettings(): (ref: string) => boolean {
  const features = followSettings(() => windowSettings.getSnapshot()?.catalog.features);
  return (ref) => !!features.value && ref in features.value;
}

/** What is wrong with the stored settings, while the app runs without them */
export const useSettingsRecovery = () => followSettings(windowSettings.getRecovery);
