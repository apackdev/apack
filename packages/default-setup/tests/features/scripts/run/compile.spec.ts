import type { ScriptScope } from '@apackdev/sdk/define';
import { describe, expect, it } from 'vitest';
import { compileExpression, compileScript, withLine } from '#features/scripts/run/compile.ts';

const scope = (params: Record<string, unknown> = {}) => ({ params, services: { twice: (n: number) => n * 2 } }) as unknown as ScriptScope;
const run = (code: string, params?: Record<string, unknown>) => compileScript(code, 'scripts/Mine.js')(scope(params));

describe('the code of a script', () => {
  it('has what a script is run with in scope, and answers what it returns', async () => {
    expect(await run('const n = services.twice(params.n);\nawait null;\nreturn { n };', { n: 4 })).toEqual({ n: 8 });
    expect(await run('')).toBeUndefined();
    expect(await run('return 1 // and nothing after')).toBe(1);
  });

  it('can load what Node has', async () => {
    expect(await run("const { basename } = await import('node:path');\nreturn basename('/a/b.txt');")).toBe('b.txt');
  });

  it('is shut off from the names around the code that runs it, so it does the same as a pack’s and as a copy', async () => {
    const around = ['body', 'names', 'file', 'compile', 'compileScript', 'require'];
    expect(await run(`return [${around.map((name) => `typeof ${name}`).join()}];`)).toEqual(around.map(() => 'undefined'));
  });

  it('may declare names of its own that the scope has', async () => {
    expect(await run('const { params: own } = { params: 2 }; { const params = own; return params; }')).toBe(2);
  });

  it.each([
    ['thrown at once', 'const a = 1;\n\nthrow new Error("No");', 'No', 3],
    ['thrown later', 'await null;\nmissing();', 'missing is not defined', 2],
    [
      'thrown by what it called',
      'const list = [1];\nlist.map((n) => {\n  return n.a.b;\n});',
      "Cannot read properties of undefined (reading 'b')",
      3,
    ],
  ])('says which line an error came from: %s', async (_when, code, message, line) => {
    const error = await run(code).catch((thrown: unknown) => withLine(thrown, 'scripts/Mine.js'));
    expect(error).toMatchObject({ message: `${message} (line ${line})` });
  });

  it('says which line can not be read', () => {
    expect(() => compileScript('const a = 1;\nconst b = ;', 'scripts/Mine.js')).toThrow(/^Unexpected token ';' \(line 2\)$/);
    // Only missed once the code is over, on a line that nobody wrote
    expect(() => compileScript('if (params.n) {\n  return 1;', 'scripts/Mine.js')).toThrow(/ \(line 2\)$/);
  });
});

describe('an error', () => {
  it('that did not come from the code is left as it is', () => {
    const error = new Error('Elsewhere');
    expect(withLine(error, 'scripts/Mine.js')).toBe(error);
    expect(withLine('just words', 'scripts/Mine.js')).toEqual(new Error('just words'));
  });
});

it('an expression is a value of the names it is given', () => {
  const taller = compileExpression('event.height > last // in metres', ['event', 'last'], 'flows/Mine/Branch 1.js');
  expect(taller({ height: 3 }, 2)).toBe(true);
  expect(() => compileExpression('event.height >', ['event'], 'flows/Mine/Branch 1.js')).toThrow(/^Unexpected token '\)' \(line 1\)$/);
});
