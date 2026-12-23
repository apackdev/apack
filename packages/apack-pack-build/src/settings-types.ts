import { compile } from 'json-schema-to-typescript';
import { _assertSettingsDefinitionStructure, type SettingsDefinition } from '@apackdev/sdk/framework';
import { isPlainObject } from '@apackdev/sdk/utils/pure';

/** Keywords whose value is data, and those whose value has a schema under each of its keys: neither's keys are keywords */
const DATA = new Set(['default', 'const', 'enum', 'examples']);
const BY_NAME = new Set(['properties', 'patternProperties', 'definitions']);

/** What may stand beside a `$ref`: anything else is about this one use of what it names */
const BESIDE_REF = new Set(['$ref', '$schema', '$id', 'definitions']);

/**
 * The schema without what only the settings page shows. The generator would make a type of each title, named after it, and
 * one more of a definition for each place that says something beside its `$ref`.
 */
function untitled(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(untitled);
  if (!isPlainObject(schema)) return schema;
  const isShown = (keyword: string) => keyword === 'title' || (typeof schema.$ref === 'string' && !BESIDE_REF.has(keyword));
  const keywords = Object.entries(schema).filter(([keyword]) => !isShown(keyword));
  return Object.fromEntries(
    keywords.map(([keyword, value]) => {
      if (DATA.has(keyword)) return [keyword, value];
      if (BY_NAME.has(keyword) && isPlainObject(value))
        return [keyword, Object.fromEntries(Object.entries(value).map(([name, of]) => [name, untitled(of)]))];
      return [keyword, untitled(value)];
    }),
  );
}

/** Generate value types from the schema, never infer narrow literal types from defaults. */
export async function generateSettingsTypes(
  definition: SettingsDefinition,
  name: string,
  options?: { validate?: (definition: SettingsDefinition) => void },
): Promise<string> {
  _assertSettingsDefinitionStructure(definition);
  options?.validate?.(definition);
  return compile({ ...(untitled(structuredClone(definition.schema)) as SettingsDefinition['schema']), title: name }, name, {
    bannerComment: '',
    unknownAny: true,
    $refOptions: { resolve: { http: false, file: false } },
  });
}
