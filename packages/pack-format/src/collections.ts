// Many values of one schema, refused at the first that is wrong. A pack may be anybody's, and wrong in as many places as its file
// has room for. Zod's own record and list tell of each, and keep what they tell once more for every level it is at: gigabytes, for
// a file of 100 KB.
import { z } from 'zod';
import { _namingRefusedValue } from './refused-value.ts';

/** Each of them by its name */
export const byName = <T extends z.ZodType>(value: T) =>
  z.record(z.string(), z.unknown()).transform((raw, scope): Record<string, z.output<T>> => {
    const taken = eachAs(value, Object.entries(raw), scope);
    return taken ? Object.fromEntries(taken) : z.NEVER;
  });

/** One after another */
export const listOf = <T extends z.ZodType>(value: T) =>
  z.array(z.unknown()).transform((raw, scope): Array<z.output<T>> => {
    const taken = eachAs(value, raw.entries(), scope);
    return taken ? taken.map(([, item]) => item) : z.NEVER;
  });

function eachAs<T extends z.ZodType, At extends string | number>(value: T, raw: Iterable<[at: At, item: unknown]>, scope: z.RefinementCtx) {
  const taken: Array<[at: At, item: z.output<T>]> = [];
  for (const [at, item] of raw) {
    const result = value.safeParse(item, { error: _namingRefusedValue });
    if (!result.success) {
      for (const issue of result.error.issues) scope.addIssue({ ...issue, path: [at, ...issue.path] });
      return undefined;
    }
    taken.push([at, result.data]);
  }
  return taken;
}
