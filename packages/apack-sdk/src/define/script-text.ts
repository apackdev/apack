// A script's code as a user edits it: the body of a function that has the names below in scope. A script a pack ships is
// written as a function of its own, whose text is taken for this once a user edits it.

/** What every script has in scope, whoever wrote it */
export const SCRIPT_NAMES = ['params', 'services', 'signal', 'progress', 'log'] as const;

// `async run({ params }) {`, `({ params }) =>` or `async function run() {`
const HEAD = /^(?:async\b\s*)?(?:function\b\s*)?(?:[\w$]+\s*)?\(\s*(?:\{([^{}]*)\})?\s*,?\s*\)\s*(=>)?\s*/;

/**
 * What is between the braces of a script's `run`. It throws for one written another way, whose text would not mean the same
 * as a body: with an argument that isn't taken apart, or with a name in it changed.
 */
export function scriptText(id: string, run: (scope: never) => unknown): string {
  const text = run.toString();
  const [head, names = '', arrow] = HEAD.exec(text) ?? [];
  const taken = names
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  if (head === undefined || taken.some((name) => !(SCRIPT_NAMES as readonly string[]).includes(name))) {
    throw new Error(
      `Write the script "${id}" as \`run({ params, services }) { … }\`, with any of ${SCRIPT_NAMES.join(', ')} in its brackets`,
    );
  }
  const body = text.slice(head.length);
  if (arrow && !body.startsWith('{')) return `return ${body.trim()};`;
  return dedented(body.slice(body.indexOf('{') + 1, body.lastIndexOf('}')));
}

function dedented(text: string): string {
  const lines = text.split('\n').map((line) => line.trimEnd());
  const depth = Math.min(...lines.slice(1).flatMap((line) => (line === '' ? [] : [line.length - line.trimStart().length])));
  const [first = '', ...rest] = lines;
  return [first.trim(), ...rest.map((line) => line.slice(depth))].join('\n').trim();
}
