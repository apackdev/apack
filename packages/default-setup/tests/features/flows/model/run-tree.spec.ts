import type { RunTree } from '@apackdev/sdk/services';
import { truncateResult } from '@apackdev/sdk/steps';
import { expect, it } from 'vitest';
import { keptOf, stepRuns } from '#features/flows/model/run-tree.ts';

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
