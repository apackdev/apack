// Code a user wrote, made into a function. It can do everything the app can, as the packs' own code does.
import { compileFunction, constants } from 'node:vm';
import { SCRIPT_NAMES, type ScriptScope } from '@apackdev/sdk/define';
import { errorMessage } from '@apackdev/sdk/utils/pure';

/**
 * A script's code as a function of what a script is run with. `file` is what its errors say they come from. Throws where the
 * code can't be read, naming the line.
 */
export function compileScript(code: string, file: string): (scope: ScriptScope) => Promise<unknown> {
  const run = compile(`return (async () => {\n${code}\n})();`, SCRIPT_NAMES, file);
  return (scope) => run(...SCRIPT_NAMES.map((name) => scope[name])) as Promise<unknown>;
}

/** An expression as a function of `names`, in the order they are given */
export const compileExpression = (code: string, names: readonly string[], file: string): ((...values: unknown[]) => unknown) =>
  compile(`return (\n${code}\n);`, names, file);

function compile(body: string, names: readonly string[], file: string): (...values: unknown[]) => unknown {
  try {
    return compileFunction(body, [...names], {
      filename: file,
      // What was written begins on the second line of the body, and is the first line to who wrote it
      lineOffset: -1,
      importModuleDynamically: constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
    }) as (...values: unknown[]) => unknown;
  } catch (error) {
    // What is missing at the end is only missed on the line after it
    throw withLine(error, file, body.split('\n').length - 2);
  }
}

/** An error as whoever wrote the code needs it: in words, with the line of theirs that it came from */
export function withLine(error: unknown, file: string, last = Infinity): Error {
  const stack = error instanceof Error ? (error.stack ?? '') : '';
  const at = stack.indexOf(`${file}:`);
  const line = at === -1 ? Number.NaN : Number.parseInt(stack.slice(at + file.length + 1), 10);
  if (!Number.isNaN(line)) return new Error(`${errorMessage(error)} (line ${Math.min(line, last)})`, { cause: error });
  return error instanceof Error ? error : new Error(errorMessage(error));
}
