/**
 * `settings.ts` and `settings-fe.ts`: the typed settings handles.
 */
import { generateSettingsTypes } from '../settings-types.ts';
import { packFeatures } from '@apackdev/pack-format';
import { dataLiteral } from '../code-literals.ts';
import { HEADER, depAlias, toPascalCase } from './output.ts';
import { depTypeImports } from './targets.ts';
import type { GenerationContext } from './context.ts';

// Definitions are manifest data; frontend accessors import schema-derived shapes as types.
export async function generateSettings(context: GenerationContext): Promise<string> {
  const { manifest, depSnapshots, depIds } = context;
  const groups = Object.entries(manifest.extensions?.settings ?? {});
  // Isolate referenced schema types too: two groups may both define a type named Project.
  const groupTypes = await Promise.all(
    groups.map(
      async ([name, definition]) =>
        `declare namespace __PackSettings_${toPascalCase(name)} {\n${await generateSettingsTypes(definition, 'Value', { validate: context.validateSettings })}\n}`,
    ),
  );
  const features = packFeatures(manifest).filter((f) => f.settings);
  const restricted = (kind: 'feature' | 'pack') =>
    [...depSnapshots]
      .flatMap(([packId, snapshot]) => {
        const declarations =
          kind === 'feature'
            ? packFeatures(snapshot.manifest)
                .filter((feature) => feature.settings)
                .map((feature) => [feature.id, feature.settings!] as const)
            : Object.entries(snapshot.manifest.extensions?.settings ?? {});
        return declarations.filter(([, definition]) => definition.access === 'owner').map(([id]) => dataLiteral(`${packId}/${id}`));
      })
      .join(' | ') || 'never';
  const featureTypes = await Promise.all(
    features.map(
      async (f) =>
        `declare namespace __FeatureSettings_${toPascalCase(f.id)} {\n${await generateSettingsTypes(f.settings!, 'Value', { validate: context.validateSettings })}\n}`,
    ),
  );
  const entries = features.map((f) => `  '${f.id}': __FeatureSettings_${toPascalCase(f.id)}.Value;`);
  const groupDeps = depTypeImports(context, 'PackGroupSettings');
  const groupQualified = depIds.map(
    (id) => `{ [K in keyof ${depAlias(id, 'PackGroupSettings')} & string as \`${id}/\${K}\`]: ${depAlias(id, 'PackGroupSettings')}[K] }`,
  );
  const deps = depTypeImports(context, 'PackFeatureSettings');
  const qualified = depIds.map(
    (id) =>
      `{ [K in keyof ${depAlias(id, 'PackFeatureSettings')} & string as \`${id}/\${K}\`]: ${depAlias(id, 'PackFeatureSettings')}[K] }`,
  );
  return `${HEADER}
import type { SettingUpdate as __SettingUpdate, SettingsHandle, ReadonlySettingsHandle } from '@apackdev/sdk/types';
import { ref } from './ref.ts';
import { runtimeServices } from './runtime-services.ts';
${deps.imports}
${groupDeps.imports}

${groupTypes.join('\n')}
${featureTypes.join('\n')}
/** Local pack preference groups, inferred from schemas rather than default literals. */
export type PackGroupSettings = {
${groups.map(([name]) => `  '${name}': __PackSettings_${toPascalCase(name)}.Value;`).join('\n')}
};

export type PackFeatureSettings = {
${entries.join('\n')}
};
type AvailableSettings = PackFeatureSettings & { [K in keyof PackFeatureSettings & string as \`${manifest.id}/\${K}\`]: PackFeatureSettings[K] }${qualified.map((t) => ` & ${t}`).join('')};
export type SettingsName = keyof AvailableSettings & string;
export type SettingsOf<K extends keyof AvailableSettings> = AvailableSettings[K];
export type SettingUpdate<K extends keyof AvailableSettings> = __SettingUpdate<SettingsOf<K>>;
export type ReadonlyFeatureSettingsName = ${restricted('feature')};
export type FeatureSettingsHandle<K extends SettingsName> = K extends ReadonlyFeatureSettingsName
  ? ReadonlySettingsHandle<SettingsOf<K>> : SettingsHandle<SettingsOf<K>>;

export const featureSettings = {
  forFeature: <K extends SettingsName>(name: K): FeatureSettingsHandle<K> =>
    runtimeServices.settingsHandle<SettingsOf<K>>({ kind: 'feature', featureRef: ref(name) }) as FeatureSettingsHandle<K>,
};

type AvailableGroups = PackGroupSettings & { [K in keyof PackGroupSettings & string as \`${manifest.id}/\${K}\`]: PackGroupSettings[K] }${groupQualified.map((t) => ` & ${t}`).join('')};
export type PackSettingsName = keyof AvailableGroups & string;
export type ReadonlyPackSettingsName = ${restricted('pack')};
export type PackSettingsHandle<K extends PackSettingsName> = K extends ReadonlyPackSettingsName
  ? ReadonlySettingsHandle<PackSettingsOf<K>> : SettingsHandle<PackSettingsOf<K>>;
export type PackSettingsOf<K extends keyof AvailableGroups> = AvailableGroups[K];
export const packSettings = {
  forGroup: <K extends PackSettingsName>(name: K): PackSettingsHandle<K> => {
    const selector: string = name;
    const qualified = selector.includes('/') ? selector : ${dataLiteral(manifest.id)} + '/' + selector;
    const [packId, groupId] = qualified.split('/');
    return runtimeServices.settingsHandle<PackSettingsOf<K>>({ kind: 'pack', packId, groupId }) as PackSettingsHandle<K>;
  },
};

`;
}

export function generateSettingsFe(context: GenerationContext): string {
  const { manifest } = context;
  return `${HEADER}
import { _createFeSettings, type FeSettingsHandle, type ReadonlyFeSettingsHandle } from '@apackdev/sdk/fe';
import type { AppSettings } from '@apackdev/sdk/types';
import { ref } from './ref.ts';
import type { SettingsOf, SettingsName, ReadonlyFeatureSettingsName, PackSettingsOf, PackSettingsName, ReadonlyPackSettingsName } from './settings.ts';
export type { SettingsOf, SettingUpdate, PackSettingsOf, PackSettingsName } from './settings.ts';

const frontendSettings = _createFeSettings();
export const bindSettings = frontendSettings.bindSettings;

export const useAppSettings = (): FeSettingsHandle<AppSettings> =>
  frontendSettings.useSettings<AppSettings>({ kind: 'app' });

export type FeatureSettingsHandle<K extends SettingsName> = K extends ReadonlyFeatureSettingsName
  ? ReadonlyFeSettingsHandle<SettingsOf<K>> : FeSettingsHandle<SettingsOf<K>>;
export type PackSettingsHandle<K extends PackSettingsName> = K extends ReadonlyPackSettingsName
  ? ReadonlyFeSettingsHandle<PackSettingsOf<K>> : FeSettingsHandle<PackSettingsOf<K>>;

export const useSettings = <K extends SettingsName>(name: K): FeatureSettingsHandle<K> =>
  frontendSettings.useSettings<SettingsOf<K>>({ kind: 'feature', featureRef: ref(name) }) as FeatureSettingsHandle<K>;

export const usePackSettings = <K extends PackSettingsName>(name: K): PackSettingsHandle<K> => {
  const selector: string = name;
    const qualified = selector.includes('/') ? selector : ${dataLiteral(manifest.id)} + '/' + selector;
  const [packId, groupId] = qualified.split('/');
  return frontendSettings.useSettings<PackSettingsOf<K>>({ kind: 'pack', packId, groupId }) as PackSettingsHandle<K>;
};
`;
}
