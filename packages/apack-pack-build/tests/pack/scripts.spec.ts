// A script runs from its text, away from the file it is written in, so what a build says of it is what running it would.
import { definePack, text, type ScriptDefinition } from '@apackdev/sdk/define';
import { describe, expect, it } from 'vitest';
import { scriptText } from '@apackdev/sdk/framework';
import { asWritten, scriptProblems } from '../../src/pack/scripts.ts';

const shout = (word: string) => word.toUpperCase();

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
      await services.repository;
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
  ['one that a package has', () => text(), 'text'],
  ['two', () => [text, shout], 'text, shout'],
])('names what is outside the script: %s', (_what, run, names) => {
  expect(problemsOf(() => 'fine', run)).toEqual([
    expect.stringMatching(`^The script "script-1" uses ${names} from outside its \`run\`\\.`),
  ]);
});

it('leaves one whose text cannot be taken to who says so', () => {
  expect(problemsOf((scope) => shout(String(scope.params.name)))).toEqual([]);
});

describe('a script that a bundler gave other names', () => {
  /** What the text of a script is taken for, when this is what the bundle has */
  const textOf = (run: string) => {
    const bundled = Object.assign(() => undefined, { toString: () => run });
    return scriptText(asWritten({ id: 'mine', kind: 'action', label: 'Mine', params: {}, run: bundled }).run);
  };

  it.each([
    ['a method', 'async run({ params, services: services2 }) {\n    return services2.pages.find(params.page);\n  }'],
    ['an arrow', '({ params, services: services2 }) => services2.pages.find(params.page)'],
    ['an arrow that waits', 'async ({ params, services: services2 }) => {\n    return services2.pages.find(params.page);\n  }'],
    ['a function', 'function({ params, services: services2 }) {\n    return services2.pages.find(params.page);\n  }'],
  ])('has its own again: %s', (_form, run) => {
    expect(textOf(run)).toBe('return services.pages.find(params.page);');
  });

  it('has them where they stand for a value, and what is only called the same as it was', () => {
    const run = `run({ params, log: log2, services: services3 }) {
    log2("services3 of log2", { services: services3, log2: Math.log2(params.n), log2 });
    const { log2: power } = Math;
    const inner = (services4) => services4 + power(2);
    return { log2 };
  }`;
    expect(textOf(run)).toBe(`log("services3 of log2", { services, log2: Math.log2(params.n), log2: log });
const { log2: power } = Math;
const inner = (services4) => services4 + power(2);
return { log2: log };`);
  });

  it('is refused all the same when its author has another name for one', () => {
    expect(textOf('run({ params: given }) {\n    return given;\n  }')).toBeUndefined();
  });
});
