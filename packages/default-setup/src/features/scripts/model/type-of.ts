// The TypeScript type of a value, from its schema, for the code editor to complete. What isn't known is `any`, since a
// script may still use it.
import type { ParamSchema } from '@apackdev/sdk/define';

export function typeOf(schema: ParamSchema): string {
  if (schema.enum) return schema.enum.map((value) => JSON.stringify(value)).join(' | ');
  if (schema.anyOf) return schema.anyOf.map(typeOf).join(' | ');
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  return types.map((type) => typeNamed(type, schema)).join(' | ');
}

/** The types of the params of a script, by name, as they are when it runs: one that may be left out may be `undefined` */
export const paramTypes = ({ properties, required = [] }: ParamSchema): Record<string, { type: string }> =>
  Object.fromEntries(
    Object.entries(properties ?? {}).map(([name, schema]) => {
      const isAlways = required.includes(name) || schema.default !== undefined;
      return [name, { type: isAlways ? typeOf(schema) : `${typeOf(schema)} | undefined` }];
    }),
  );

function typeNamed(type: string | undefined, schema: ParamSchema): string {
  switch (type) {
    case 'string':
    case 'number':
    case 'boolean':
    case 'null':
      return type;
    case 'integer':
      return 'number';
    case 'array':
      return `Array<${schema.items ? typeOf(schema.items) : 'any'}>`;
    case 'object': {
      if (typeof schema.additionalProperties === 'object') return `Record<string, ${typeOf(schema.additionalProperties)}>`;
      const fields = Object.entries(schema.properties ?? {}).map(([name, part]) => {
        const isAlways = schema.required?.includes(name) || part.default !== undefined;
        return `${JSON.stringify(name)}${isAlways ? '' : '?'}: ${typeOf(part)}`;
      });
      return fields.length > 0 ? `{ ${fields.join('; ')} }` : 'Record<string, any>';
    }
    default:
      return 'any';
  }
}
