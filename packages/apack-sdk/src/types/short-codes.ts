import type { RowRules } from '@elmdb/ears';

/**
 * @internal Which entity type numbered a short code, from the prefixes in these types' rules: `THR-41` → `Thread`. Undefined
 * for what isn't `<prefix>-<n>`, and for a prefix that none of them has. No two types of the app have the same.
 */
export function _shortCodeTypes(
  rules: ReadonlyArray<readonly [type: string, rules: Partial<RowRules>]>,
): (code: string) => string | undefined {
  const byPrefix = new Map(rules.flatMap(([type, { shortCode }]) => (shortCode ? [[shortCode, type] as const] : [])));
  return (code) => {
    const [, prefix = ''] = /^(.+)-[1-9][0-9]*$/.exec(code) ?? [];
    return byPrefix.get(prefix);
  };
}
