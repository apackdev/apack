// A script runs from its text, away from the file it is written in, so what a build says of it is what running it would.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { definePack, type ScriptDefinition } from '@apackdev/sdk/define';
import { afterAll, describe, expect, it } from 'vitest';
import { scriptText } from '@apackdev/sdk/framework';
import { asWritten, atTheEdge, scriptProblems } from '../../../src/pack-build/pack/scripts.ts';

const shout = (word: string) => word.toUpperCase();
/** A script as the bundle of its pack has it */
const bundled = (run: string): ScriptDefinition['run'] => Object.assign(() => undefined, { toString: () => run });

const problemsOf = (...runs: ScriptDefinition['run'][]) =>
  scriptProblems(
    definePack({
      id: 'mine',
      name: 'Mine',
      features: {},
      scripts: runs.map((run, index) => ({ id: `script-${index}`, kind: 'action', label: 'Script', params: {}, run })),
    }),
  );

it('has nothing to say of one that uses what is in its brackets, what it declares and what Node has', () => {
  const run: ScriptDefinition['run'] = async ({ params, services, signal, progress, log }) => {
    const [first, ...rest] = Object.entries(params);
    class Seen extends Map<string, number> {
      readonly started = Date.now();
    }
    function depth(n: number): number {
      return n > 0 ? depth(n - 1) : NaN;
    }
    const seen = new Seen();
    words: for (const [name] of rest) {
      for (const letter of name) {
        if (letter === '-') continue words;
        seen.set(letter, (seen.get(letter) ?? 0) + 1);
      }
    }
    try {
      progress(`${process.pid} ${depth(3)}`);
      await services.inference;
    } catch (error) {
      log.warn('Not read', { error });
    }
    return { first, seen, signal, at: new URL('app:notes').href };
  };
  expect(problemsOf(run)).toEqual([]);
});

it.each<[string, ScriptDefinition['run'], string]>([
  ['a function beside it, named once', ({ params }) => shout(shout(String(params.name))), 'shout'],
  ['one it hands on', () => ({ shout }), 'shout'],
  ['one that a package has', bundled('() => (0, import_define.text)()'), 'text'],
  ['two', bundled('() => [import_define.text, shout]'), 'text, shout'],
])('names what is outside the script: %s', (_what, run, names) => {
  expect(problemsOf(() => 'fine', run)).toEqual([
    expect.stringMatching(`^The script "script-1" uses ${names} from outside its \`run\`\\.`),
  ]);
});

it('leaves one whose text cannot be taken to who says so', () => {
  expect(problemsOf((scope) => shout(String(scope.params.name)))).toEqual([]);
});

describe('a script as its author wrote it', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'scripts-'));
  afterAll(() => fs.rmSync(folder, { recursive: true }));

  /** What is taken of a script whose function begins at the mark in `source` */
  const textOf = (source: string) => {
    const file = path.join(folder, 'script.ts');
    fs.writeFileSync(file, source.replace('▸', ''));
    const before = source.slice(0, source.indexOf('▸')).split('\n');
    const place = { file, line: before.length, column: before.at(-1)!.length + 1 };
    return atTheEdge(
      scriptText(asWritten({ id: 'mine', kind: 'action', label: 'Mine', params: {}, run: bundled('() => loaded') }, place).run)!,
    );
  };

  it.each([
    ['a method', 'defineAction({ ▸run({ params }) { return params.page; } })'],
    ['a method that waits', 'defineAction({ ▸async run({ params }: Given): Promise<string> { return params.page; } })'],
    ['an arrow', 'defineAction({ run: ▸({ params }) => params.page })'],
    ['an arrow that waits', 'defineAction({ run: ▸async ({ params }: Given) => { return params.page; } })'],
    ['a function', 'defineAction({ run: ▸function ({ params }) { return params.page; } })'],
    ['one that is written beside it', 'const run = ▸({ params }: Given): string => params.page;\ndefineAction({ run })'],
  ])('is taken from %s', (_form, source) => {
    expect(textOf(source)).toBe('return params.page;');
  });

  it('has its comments, its empty lines and its names, and none of its types', () => {
    const source = `const tidy = defineAction({
  id: 'tidy',
  /** Says how many there are of each */
  ▸async run({ params, services }: ScriptScope<{ ids: string[] }>): Promise<Map<string, number>> {
    type Row = { name: string };
    interface Seen extends Map<string, number> {}
    // As 'Pages' has them, the newest first
    const seen: Seen = new Map<string, number>();

    for (const id of params.ids as readonly string[]) {
      const row = services.data.find<Row>(id)! satisfies Row;
      const name = <T,>(given?: T): T | string => given ?? row!.name;
      let count!: number;
      seen.set(name(<string>id), count < 2 ? 1 : 2);
    }
    return seen;
  },
});`;
    expect(textOf(source)).toBe(`// As 'Pages' has them, the newest first
const seen = new Map();

for (const id of params.ids) {
  const row = services.data.find(id);
  const name = (given) => given ?? row.name;
  let count;
  seen.set(name(id), count < 2 ? 1 : 2);
}
return seen;`);
  });

  it('is the same of a file that Windows has', () => {
    const source = 'defineAction({\n  ▸run() {\n    const one = `1\n2`;\n    return one;\n  },\n})';
    expect(textOf(source.replaceAll('\n', '\r\n'))).toBe('const one = `1\n2`;\nreturn one;');
  });

  it('is as it was loaded where more of it than its types is TypeScript’s', () => {
    expect(textOf('defineAction({ ▸run() { return new (class { readonly at = 1; })(); } })')).toBe('return loaded;');
  });
});

describe('the lines of a script', () => {
  it('begin at the edge, as far in from it as they were from each other', () => {
    const code = `// Only what is new
      if (params.n < 0) {
        return 'less';
      }

      return params.n;`;
    expect(atTheEdge(code)).toBe(`// Only what is new
if (params.n < 0) {
  return 'less';
}

return params.n;`);
  });

  it('stay where they are within a string, which says the same so', () => {
    const lines = [
      ['const word = "one \\', 'const word = "one \\'],
      ['      two";', '      two";'],
      ['    return `Rules:  ', 'return `Rules:  '],
      ['- the first', '- the first'],
      ['        - the ${[word]', '        - the ${[word]'],
      ['      .join()}', '  .join()}'],
      ['      `;', '      `;'],
    ];
    const [before, after] = [0, 1].map((side) => lines.map((line) => line[side]).join('\n'));
    expect(atTheEdge(before!)).toBe(after);
    expect(new Function(after!)()).toBe(new Function(before!)());
  });
});
