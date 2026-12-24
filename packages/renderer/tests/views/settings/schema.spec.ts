// What the editor of all settings is told of them: one schema for the document they are kept in, which comes and goes with
// the editor and leaves alone what other editors are checked by
import { expect, it } from 'vitest';
import type { SettingsCatalog, SettingsDefinition } from '@apackdev/sdk/framework';
import { registerSettingsEditorSchema, settingsEditorSchema, type JsonDefaults } from '@/views/settings/schema';

const display: SettingsDefinition = {
  title: 'Display',
  schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false },
  defaults: { name: 'Ada' },
};
const catalog: SettingsCatalog = {
  revision: 3,
  app: { title: 'App', schema: { type: 'object' }, defaults: { appearance: 'dark' } },
  packs: { first: { assistant: display }, second: { assistant: display } },
  features: { 'first/code': display },
};

it('has each owner’s settings as it declares them, and requires those there are', () => {
  const declared = { ...display.schema, title: 'Display', default: { name: 'Ada' } };
  const { fileMatch, schema } = settingsEditorSchema(catalog, 'inmemory://settings/one');
  expect(fileMatch).toEqual(['inmemory://settings/one']);
  expect(schema).toMatchObject({
    properties: {
      app: { type: 'object', title: 'App', default: { appearance: 'dark' } },
      packs: {
        properties: { first: { properties: { assistant: declared }, required: ['assistant'] } },
        required: ['first', 'second'],
      },
      features: { properties: { 'first/code': declared }, required: ['first/code'] },
    },
    required: ['app', 'packs', 'features'],
    additionalProperties: false,
  });
});

it('comes and goes without the schemas of other editors', () => {
  const unrelated = { uri: 'other-schema', fileMatch: ['inmemory://other'], schema: { type: 'string' } };
  let options: JsonDefaults['diagnosticsOptions'] = { validate: true, enableSchemaRequest: false, schemas: [unrelated] };
  const defaults = {
    get diagnosticsOptions() {
      return options;
    },
    setDiagnosticsOptions(value: typeof options) {
      options = value;
    },
  } as JsonDefaults;
  const names = () => options.schemas!.map(({ fileMatch }) => fileMatch![0]);
  const [one, two] = ['inmemory://settings/one', 'inmemory://settings/two'];
  registerSettingsEditorSchema(defaults, catalog, one);
  const stopTwo = registerSettingsEditorSchema(defaults, catalog, two);
  const stopOne = registerSettingsEditorSchema(defaults, { ...catalog, packs: {} }, one);
  expect(names()).toEqual(['inmemory://other', two, one]);
  expect(options.schemas!.at(-1)).toEqual(settingsEditorSchema({ ...catalog, packs: {} }, one));
  stopTwo();
  stopOne();
  expect(options).toEqual({ validate: true, enableSchemaRequest: false, schemas: [unrelated] });
});
