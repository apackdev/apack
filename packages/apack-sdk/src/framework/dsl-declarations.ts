/** What the script editor completes against has to be there for each kind of script a pack declares, and for no other. */
export function dslDefinitionsProblem(
  declarations: Readonly<Record<string, unknown>> | undefined,
  definitions: Readonly<Record<string, string>> | undefined,
): string | undefined {
  const names = Object.keys(declarations ?? {});
  if (!names.length) return definitions === undefined ? undefined : 'There are script definitions, and no declared "dsl"';
  for (const name of names) {
    if (!definitions || !Object.hasOwn(definitions, name)) return `Missing compiled script definitions for DSL "${name}"`;
  }
  for (const name of Object.keys(definitions!)) {
    if (!names.includes(name)) return `Compiled script definitions name undeclared DSL "${name}"`;
  }
}
