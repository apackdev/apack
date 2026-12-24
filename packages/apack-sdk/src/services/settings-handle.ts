import type { SettingsHandle, SettingsTarget } from '../types/settings.ts';
import type { SettingsService } from './settings.ts';

/** @internal The settings of one owner, over the service that has them all */
export function _settingsHandle<T>(target: SettingsTarget, service: SettingsService): SettingsHandle<T> {
  return {
    get: () => service.get<T>(target),
    onChange: (listener) => service.onChange(() => listener(service.get<T>(target))),
    set: ({ path, value, condition }) => service.set(target, path, value, condition),
    reset: (path) => service.reset(target, path),
  };
}
