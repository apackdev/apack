import { onScopeDispose, shallowRef } from 'vue';
import { settingsDefinition } from '@apackdev/host/fe';
import type { SettingsCatalog } from '@apackdev/sdk/framework';
import { HOST_PACK_ID, splitRef } from '@apackdev/sdk/define';
import type { SettingsTarget } from '@apackdev/sdk';
import { fePacks } from '@/runtime/packs';

/** Whose settings they are: the pack that declares them, and what a message about them calls them */
export function ownerOf(target: SettingsTarget): { packId: string; name: string } {
  switch (target.kind) {
    case 'app':
      return { packId: HOST_PACK_ID, name: `${HOST_PACK_ID}/application` };
    case 'feature':
      return { packId: splitRef(target.featureRef)!.packId, name: target.featureRef };
    case 'pack':
      return { packId: target.packId, name: `${target.packId}/${target.groupId}` };
  }
}

/** Settings of one owner that are drawn together */
export interface DrawnSettings {
  target: SettingsTarget;
  /** Only these of them, by name */
  fields?: readonly string[];
}

/** What such settings are drawn from: what their owner declares of them. Nothing for an owner that is gone */
export function declarationOf(catalog: SettingsCatalog | undefined, { target, fields }: DrawnSettings) {
  const definition = catalog && settingsDefinition(catalog, target);
  if (!definition || !fields) return definition;
  const properties = definition.schema.properties as Record<string, unknown>;
  const schema = { ...definition.schema, properties: Object.fromEntries(fields.map((name) => [name, properties[name]])) };
  return { ...definition, schema, layout: undefined };
}

/**
 * What packs draw of their settings themselves: a whole form of one owner's, the part a page's layout names by its path, or
 * the icon of a page. It is followed, since a pack comes, goes and is built again while its page is open.
 */
export function useSettingsComponents() {
  const revision = shallowRef(0);
  onScopeDispose(
    fePacks.onChanged(() => {
      revision.value++;
    }),
  );
  return {
    formOf(target: SettingsTarget) {
      void revision.value;
      return fePacks.settingsForm(target);
    },
    partOf(target: SettingsTarget, path: string) {
      void revision.value;
      return fePacks.settingsPart(target, path);
    },
    iconOf(target: SettingsTarget) {
      void revision.value;
      return fePacks.settingsIcon(target);
    },
  };
}
