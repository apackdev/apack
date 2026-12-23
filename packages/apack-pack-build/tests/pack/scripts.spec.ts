// A script runs from its text, away from the file it is written in, so what a build says of it is what running it would.
import { definePack, text, type ScriptDefinition } from '@apackdev/sdk/define';
import { expect, it } from 'vitest';
import { scriptProblems } from '../../src/pack/scripts.ts';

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
