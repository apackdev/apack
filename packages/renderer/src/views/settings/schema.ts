import type * as Monaco from 'monaco-editor';
import type { SettingsCatalog, SettingsDefinition } from '@apackdev/sdk/framework';
import { FEATURE_ID_PATTERN, PACK_ID_PATTERN } from '@apackdev/sdk/define';

export type JsonDefaults = typeof Monaco.json.jsonDefaults;
type SchemaResource = NonNullable<JsonDefaults['diagnosticsOptions']['schemas']>[number];

const FEATURE_REF_PATTERN = `${PACK_ID_PATTERN.source.slice(0, -1)}/${FEATURE_ID_PATTERN.source.slice(1)}`;

/** An object that has to have each of `values`, whose names, and those of any it has beside them, are of `pattern` */
function each<T>(values: Readonly<Record<string, T>>, schemaOf: (value: T) => object, pattern: string) {
  const properties = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, schemaOf(value)]));
  return { type: 'object', properties, required: Object.keys(properties), propertyNames: { pattern } };
}
const owner = ({ schema, title, defaults }: SettingsDefinition) => ({ ...schema, title, default: defaults });
const groups = (ofPack: Readonly<Record<string, SettingsDefinition>>) => each(ofPack, owner, FEATURE_ID_PATTERN.source);

/** What the editor of all settings checks them by: the one document they are kept in, each owner's as it declares them */
export function settingsEditorSchema({ app, packs, features }: SettingsCatalog, modelUri: string): SchemaResource {
  return {
    uri: `apack-settings://schema/${encodeURIComponent(modelUri)}`,
    fileMatch: [modelUri],
    schema: {
      $schema: 'http://json-schema.org/draft-07/schema#',
      type: 'object',
      properties: {
        app: owner(app),
        // Those of a pack that is gone are kept, and so are allowed
        packs: { ...each(packs, groups, PACK_ID_PATTERN.source), additionalProperties: groups({}) },
        features: each(features, owner, FEATURE_REF_PATTERN),
      },
      required: ['app', 'packs', 'features'],
      additionalProperties: false,
    },
  };
}

/** Has the editor of this model check it by the settings there are, until the function it answers is called */
export function registerSettingsEditorSchema(defaults: JsonDefaults, catalog: SettingsCatalog, modelUri: string): () => void {
  const added = settingsEditorSchema(catalog, modelUri);
  const others = () => (defaults.diagnosticsOptions.schemas ?? []).filter(({ uri }) => uri !== added.uri);
  defaults.setDiagnosticsOptions({ ...defaults.diagnosticsOptions, schemas: [...others(), added] });
  return () => defaults.setDiagnosticsOptions({ ...defaults.diagnosticsOptions, schemas: others() });
}
