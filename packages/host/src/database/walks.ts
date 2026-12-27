// What a developer is told of a query that read a type's rows one by one for want of an index: which code asked it, and what
// the pack of the entity declares so that the database looks the rows up.
import type { QueryFilter, UnindexedWalkWarning } from '@elmdb/ears';
import { _callSite } from '@apackdev/sdk/runtime/internals';

/** How many rows a query reads before it is worth saying */
const WORTH_SAYING = 2000;

/** The fields that a filter compares, by the declaration that has the database look them up */
function comparedIn(filter: QueryFilter): { indexed: string[]; substrings: string[] } {
  switch (filter.op) {
    case 'and':
    case 'or': {
      const all = filter.filters.map(comparedIn);
      return { indexed: all.flatMap(({ indexed }) => indexed), substrings: all.flatMap(({ substrings }) => substrings) };
    }
    case 'not':
      return comparedIn(filter.filter);
    case 'hasLink':
      return { indexed: [], substrings: [] };
    case 'contains':
    case 'regex':
      return { indexed: [], substrings: [filter.field] };
    default:
      return { indexed: [filter.field], substrings: [] };
  }
}

/** Tells `say` of a walk over so many rows that an index is worth declaring, where one would have helped */
export function sayOfWalk({ rowsScanned, spec }: UnindexedWalkWarning, say: (message: string) => void): void {
  if (rowsScanned < WORTH_SAYING) return;
  const compared = (spec.steps ?? []).flatMap((step) => (step.kind === 'filter' ? [comparedIn(step.expr)] : []));
  const declarations = (['indexed', 'substrings'] as const).flatMap((option) => {
    const fields = [...new Set(compared.flatMap((found) => found[option]))];
    return fields.length === 0 ? [] : [`\`${option}: [${fields.map((field) => `'${field}'`).join(', ')}]\``];
  });
  if (declarations.length === 0) return;
  const { source } = spec;
  const types = source.kind === 'type' ? [source.typeName] : source.kind === 'types' ? source.typeNames : ['every entity'];
  say(
    `A query read ${rowsScanned} rows of ${types.join(' and ')} one by one (${_callSite()}). `
      + `The entity's ${declarations.join(' and ')} would have the database look them up`,
  );
}
