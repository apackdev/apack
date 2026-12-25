import type { RunTree } from '@apackdev/sdk/services';
import { truncateResult } from '@apackdev/sdk/utils/pure';
import { expect, it } from 'vitest';
import { keptOf, splitAnswer, stepRuns } from '#features/flows/model/run-tree.ts';

let count = 0;
const node = (of: object, children: RunTree[] = []): RunTree =>
  ({ id: `RunNode-${++count}`, label: '', status: 'completed', startedAt: 0, ...of, children }) as unknown as RunTree;

it('a card finds what became of its step, in a branch too, and not that of a step of another flow with its id', () => {
  const tree = node({ kind: 'flow' }, [
    node({ kind: 'step', stepId: 'first', result: 1 }),
    node({ kind: 'step', stepId: 'choose' }, [node({ kind: 'step', stepId: 'inner', result: 2 })]),
    node({ kind: 'step', stepId: 'other' }, [node({ kind: 'flow' }, [node({ kind: 'step', stepId: 'first', result: 3 })])]),
  ]);
  const runs = stepRuns(tree);
  expect([...runs.keys()]).toEqual(['first', 'choose', 'inner', 'other']);
  expect([runs.get('first')?.result, runs.get('inner')?.result]).toEqual([1, 2]);
});

it('a value that was cut is what was kept of it', () => {
  const long = truncateResult('a'.repeat(100_000));
  expect(long).toMatchObject({ _truncated: true });
  expect(keptOf(long)).toMatch(/^a+/);
  expect([keptOf('short'), keptOf(null), keptOf({ value: 5 })]).toEqual(['short', null, { value: 5 }]);
});

it('what a model wrote is its answer, and of a branch the one that was taken', () => {
  const answered = (type: string, result: unknown) => splitAnswer(node({ kind: 'step', type, result }));
  const usage = { totalTokens: 9 };
  expect(answered('model', { text: 'Hello', usage })).toEqual({ main: 'Hello', rest: { usage } });
  expect(answered('model', { text: '{"a":1}', output: { a: 1 } })).toEqual({ main: { a: 1 }, rest: { text: '{"a":1}' } });
  expect(answered('branch', { taken: 'Loud' })).toEqual({ main: 'Loud' });
  expect(answered('branch', { taken: null })).toEqual({ main: undefined });
  expect(answered('action', { text: 'Hello', usage })).toEqual({ main: { text: 'Hello', usage } });
  // A long answer is cut with what is said of it, and is still found in what was kept
  const { main } = answered('model', truncateResult({ text: 'a'.repeat(100_000), usage }));
  expect(keptOf(main)).toMatch(/^a+/);
});
