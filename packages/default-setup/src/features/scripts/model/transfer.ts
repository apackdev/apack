// A script as a file: its JSON, whole, under the id that flows know it by.
import type { ParamSchema, ParamsSchema } from '@apackdev/sdk/define';
import { fieldsOf, type ScriptFields } from './items.ts';
import { idAt, nameAt, objectAt, objectsIn, oneOf, optionalAt, textAt } from './parse.ts';

export interface ScriptFile extends ScriptFields {
  id: string;
}

export const scriptFile = (script: ScriptFile): string => `${JSON.stringify({ id: script.id, ...fieldsOf(script) }, null, 2)}\n`;

/** The scripts in a file. Throws for one that holds anything else, saying what is wrong and where */
export const scriptsIn = (text: string): ScriptFile[] =>
  objectsIn(text).map((script) => {
    if (script.triggers !== undefined) throw new Error('This is a flow. Import it in Flows');
    return {
      id: idAt('Script')(script.id, 'id'),
      kind: oneOf(['action', 'prompt'])(script.kind, 'kind'),
      label: nameAt(script.label, 'label'),
      category: nameAt(script.category, 'category'),
      params: paramsAt(script.params, 'params'),
      code: textAt(script.code, 'code'),
      ...optionalAt<Pick<ScriptFields, 'description' | 'output'>>(script, '', { description: textAt, output: schemaAt }),
    };
  });

export function paramsAt(value: unknown, at: string): ParamsSchema {
  const params = objectAt(value, at);
  const properties = objectAt(params.properties, `${at}.properties`);
  for (const [name, schema] of Object.entries(properties)) schemaAt(schema, `${at}.properties.${name}`);
  return { ...params, type: 'object', properties } as ParamsSchema;
}

const schemaAt = (value: unknown, at: string): ParamSchema => objectAt(value, at) as ParamSchema;
