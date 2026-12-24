// A script's code as a user edits it: the body of a function that has the names below in scope. A script a pack ships is
// written as a function of its own, whose text is taken for this once a user edits it.

/** What every script has in scope, whoever wrote it */
export const SCRIPT_NAMES = ['params', 'services', 'signal', 'progress', 'log'] as const;

// `async run({ params })`, `({ params }) =>` or `async function run()`
const HEAD = /^(?:async\b\s*)?(?:function\b\s*)?(?:[\w$]+\s*)?\(\s*(?:\{([^{}]*)\})?\s*,?\s*\)\s*(?:=>)?\s*/;
const COMMENTS = /^(?:\/\/.*\s*|\/\*[\s\S]*?\*\/\s*)*/;

/**
 * What is between the braces of a script's `run`, its lines as far in as they stand there. There is nothing to take of one that
 * is written another way, whose text would not mean the same as a body: with an argument that isn't taken apart, or with a name
 * in it changed.
 */
export function scriptText(run: (scope: never) => unknown): string | undefined {
  const text = run.toString();
  const [head, names = ''] = HEAD.exec(text) ?? [];
  const taken = names
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  if (head === undefined || taken.some((name) => !(SCRIPT_NAMES as readonly string[]).includes(name))) return undefined;
  const [comments] = COMMENTS.exec(text.slice(head.length))!;
  const body = text.slice(head.length + comments.length);
  if (body.startsWith('{')) return body.slice(1, body.lastIndexOf('}')).trim();
  // An arrow that only answers. A comment before its answer comes before the `return`, which would end at the line otherwise
  return `${comments}return ${body.trim()};`;
}
