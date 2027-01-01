import { expect, it } from 'vitest';
import { labelOf, type ToolsState } from '#extensions/blocks/display/tool-activity-label.ts';
import type { ToolActivityEntry } from '#features/threads/be/types.ts';
import type { ToolKind } from '#features/threads/entities.ts';

type Use = [kind: ToolKind | undefined, status?: ToolActivityEntry['status'], durationMs?: number];

const entriesOf = (uses: Use[]): ToolActivityEntry[] =>
  uses.map(([kind, status = 'ok', durationMs], index) => ({ id: `${index}`, tool: 'any', summary: '', kind, status, durationMs }));

const cases: Array<[label: string, state: ToolsState, ...uses: Use[]]> = [
  ['No activity', 'done'],
  ['Read 1 file', 'done', ['read']],
  ['Ran 2 searches', 'done', ['search'], ['search']],
  ['Read 2 files, ran 1 command', 'done', ['read'], ['run'], ['read']],
  ['Ran 3 tools', 'done', ['read'], ['run'], ['edit']],
  ['Ran 1 tool', 'done', [undefined]],
  ['Edited 2 files · 1 error', 'error', ['edit'], ['edit', 'error']],
  ['Read 1 file · 1 tool stopped', 'done', ['read'], ['run', 'stopped']],
  ['Ran 1 command · 2 tools denied', 'done', ['run', 'denied'], ['run'], ['fetch', 'denied']],
  ['Waiting to run 1 command', 'waiting', ['run', 'running']],
  ['Read 1 file · waiting to run 1 command', 'waiting', ['read'], ['run', 'running']],
  [
    'Edited 1 file · 1 error · waiting to edit 2 files, run 1 command',
    'waiting',
    ['edit', 'error'],
    ['edit', 'running'],
    ['run', 'running'],
    ['edit', 'running'],
  ],
  ['Waiting to run 3 tools', 'waiting', ['fetch', 'running'], ['run', 'running'], ['edit', 'running']],
  ['Working', 'streaming'],
  ['Fetching 2 pages', 'streaming', ['fetch'], ['fetch', 'running']],
  ['Working', 'streaming', ['read'], ['fetch', 'running']],
  ['Running a command', 'streaming', ['read'], ['run', 'running', 2000]],
  ['Running a command (5 s)', 'streaming', ['run', 'running', 5000]],
  ['Running a command (12 s)', 'streaming', ['run', 'running', 12_400]],
  ['Running a command (1 min 5 s)', 'streaming', ['run', 'running', 65_000]],
  ['Running 2 commands', 'streaming', ['run', 'running'], ['run', 'running']],
];

it.each(cases)('says "%s" of tools that are %s', (label, state, ...uses) => {
  expect(labelOf(entriesOf(uses), state)).toBe(label);
});

it('says that it plans while its first tool is awaited', () => {
  expect(labelOf([], 'streaming', 'plan')).toBe('Planning');
});
