import type { FlowDocument, FlowStep } from '@apackdev/sdk/define';
import { describe, expect, it } from 'vitest';
import { cardAbove, cardBeside, cardLeftBy, detailOf, listName, placeInWords, type Direction } from '#features/flows/model/cards.ts';
import { findStep, idsOf, listsOf } from '#features/flows/model/document.ts';
import { patchBranch, patchStep, removeCard } from '#features/flows/model/edits.ts';
import { catalog } from '../../../_support/flow-catalog.ts';

const action = (id: string): FlowStep => ({ id, type: 'action' });
const branch = (id: string, lists: FlowStep[][], otherwise?: FlowStep[]): FlowStep => ({
  id,
  type: 'branch',
  branches: lists.map((steps) => ({ when: { all: [] }, steps })),
  ...(otherwise && { else: otherwise }),
});

/** first · choose [ a b | (nothing) | c [ deep ] | else: d ] · after, and `other` under a second trigger */
const flow: FlowDocument = {
  label: 'A flow',
  triggers: [
    {
      id: 'start',
      on: { event: 'thing.happened' },
      steps: [
        action('first'),
        branch('choose', [[action('a'), action('b')], [], [action('c'), branch('inner', [[action('deep')]])]], [action('d')]),
        action('after'),
      ],
    },
    { id: 'daily', on: { schedule: '0 9 * * *' }, steps: [action('other')] },
  ],
};

describe('the arrows', () => {
  it.each<[string, Direction, string | undefined]>([
    ['start', 'down', 'first'],
    ['first', 'up', 'start'],
    ['first', 'down', 'choose'],
    // Into the first branch with a step in it, along that, and out below
    ['choose', 'down', 'a'],
    ['a', 'up', 'choose'],
    ['a', 'down', 'b'],
    ['b', 'down', 'after'],
    ['after', 'up', 'b'],
    ['deep', 'down', 'after'],
    // Across at the same height, past the branch with nothing in it, and to the end of a shorter one
    ['a', 'right', 'c'],
    ['b', 'right', 'inner'],
    ['inner', 'right', 'd'],
    ['d', 'left', 'c'],
    ['c', 'left', 'a'],
    ['a', 'left', undefined],
    ['d', 'right', undefined],
    ['deep', 'right', undefined],
    ['first', 'right', undefined],
    // From one trigger's steps to the next one's
    ['after', 'down', 'daily'],
    ['daily', 'up', 'after'],
    ['daily', 'down', 'other'],
    ['other', 'down', undefined],
    ['start', 'up', undefined],
  ])('from %s, %s is %s', (from, direction, to) => expect(cardBeside(flow, from, direction)).toBe(to));

  it('reach every card', () => {
    const reached = new Set(['start']);
    for (const id of reached) {
      for (const direction of ['up', 'down', 'left', 'right'] as const) {
        const beside = cardBeside(flow, id, direction);
        if (beside) reached.add(beside);
      }
    }
    expect(reached).toEqual(idsOf(flow));
  });
});

it('a card that goes leaves one to go on from, which is still there', () => {
  const next = (id: string) => cardLeftBy(flow, id);
  expect([next('first'), next('a'), next('b'), next('d'), next('after')]).toEqual(['choose', 'b', 'a', 'choose', 'choose']);
  expect([next('start'), next('daily'), next('other')]).toEqual(['daily', 'start', 'daily']);
  for (const id of idsOf(flow)) expect(idsOf(removeCard(flow, id))).toContain(next(id));
});

it('a place is under the step before it, or what its list is of', () => {
  expect(cardAbove(flow, { list: { trigger: 'start' }, index: 0 })).toBe('start');
  expect(cardAbove(flow, { list: { trigger: 'start' }, index: 2 })).toBe('choose');
  expect(cardAbove(flow, { list: { step: 'choose', branch: 1 }, index: 0 })).toBe('choose');
  expect(cardAbove(flow, { list: { step: 'choose', branch: 'else' }, index: 1 })).toBe('d');
});

it('where a card is, is said with the branch it is in', () => {
  expect(['daily', 'after', 'b', 'd', 'deep'].map((id) => placeInWords(flow, id))).toEqual([
    '2 of 2',
    '3 of 3',
    '2 of 2 in Branch 1',
    '1 of 1 in Otherwise',
    '1 of 1 in Branch 1',
  ]);
  const { step } = findStep(
    patchBranch(patchStep(flow, 'choose', { elseLabel: 'All the rest' }), 'choose', 0, { label: 'Big' }),
    'choose',
  )!;
  expect(listsOf(step).map(({ list }) => listName(step, list))).toEqual(['Big', 'Branch 2', 'Branch 3', 'All the rest']);
});

describe('what a card says under its name', () => {
  it.each<[string, Omit<FlowStep, 'id'>]>([
    // In the order the action takes them, not that of the step
    [
      'Hello {title} · {name}',
      { type: 'action', action: 'my-pack/notify', params: { text: '$.event.by.name', title: 'Hello {{ $.event.title }}' } },
    ],
    ['Notify me · Hi', { type: 'action', action: 'my-pack/notify', label: 'Tell me', params: { title: 'Hi' } }],
    ['Find the page first: {output}', { type: 'model', text: 'Find the page\n\nfirst: {{ $.last.output }}' }],
    ['return event.title;', { type: 'action', code: '\n  return event.title;\n// and more' }],
    ['Run Tidy up', { type: 'run-flow', flow: 'Flow-2', label: 'Afterwards' }],
    ['', { type: 'branch', branches: [] }],
    ['', { type: 'action' }],
  ] as Array<[string, Omit<FlowStep, 'id'>]>)('%s', (words, step) => {
    expect(detailOf(catalog, { ...step, id: 'a' } as FlowStep)).toBe(words);
  });
});
