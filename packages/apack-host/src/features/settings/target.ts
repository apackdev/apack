// Whose settings a target names: the app's, a pack group's or a feature's.
import type { SettingsCatalog, SettingsDefinition } from '@apackdev/sdk/framework';
import type { SettingsTarget } from '@apackdev/sdk/types';
import { splitRef, PACK_ID_PATTERN, FEATURE_ID_PATTERN } from '@apackdev/sdk/ids';
import { hasOwn, isPlainObject } from '@apackdev/sdk/utils/pure';
import { SettingsRefusedError } from './document.ts';

export function assertSettingsTarget(target: unknown): asserts target is SettingsTarget {
  if (!isPlainObject(target)) throw new SettingsRefusedError(['A settings target must identify its owner']);
  const keys = Object.keys(target);
  if (target.kind === 'app' && keys.length === 1) return;
  if (target.kind === 'feature' && keys.length === 2 && typeof target.featureRef === 'string' && splitRef(target.featureRef)) return;
  if (
    target.kind === 'pack'
    && keys.length === 3
    && typeof target.packId === 'string'
    && PACK_ID_PATTERN.test(target.packId)
    && typeof target.groupId === 'string'
    && FEATURE_ID_PATTERN.test(target.groupId)
  )
    return;
  throw new SettingsRefusedError(['A settings target must identify app, pack/group or feature ownership']);
}

/** What declares the settings `target` names, or nothing when no installed pack does */
export function settingsDefinition(definitions: SettingsCatalog, target: SettingsTarget): SettingsDefinition | undefined {
  assertSettingsTarget(target);
  if (target.kind === 'app') return definitions.app;
  if (target.kind === 'feature')
    return hasOwn(definitions.features, target.featureRef) ? definitions.features[target.featureRef] : undefined;
  const groups = hasOwn(definitions.packs, target.packId) ? definitions.packs[target.packId] : undefined;
  return groups && hasOwn(groups, target.groupId) ? groups[target.groupId] : undefined;
}
