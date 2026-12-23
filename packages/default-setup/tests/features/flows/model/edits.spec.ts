import type { FlowDocument, FlowStep } from '@apackdev/sdk/define';
import { describe, expect, it } from 'vitest';
import { findStep, idsOf, readsEvent, stepsBefore, stepsOf } from '#features/flows/model/document.ts';
import {
  addBranch,
  addStep,
  addTrigger,
  duplicateCard,
  duplicateStep,
  duplicateTrigger,
  moveBranch,
  moveCard,
  moveStep,
  moveTrigger,
  patchBranch,
  patchParam,
  patchStep,
  patchTrigger,
  placeBeside,
  placeInBranchBeside,
  removeBranch,
  removeCard,
  removeStep,
  removeTrigger,
} from '#features/flows/model/edits.ts';

const action = (id: string, params?: Record<string, unknown>): FlowStep => ({
  id,
  type: 'action',
  action: 'my/do',
  ...(params && { params }),
});

/** first · choose [ yes: a b | no: c | else: d ] · after, under one trigger, and `other` under a second */
const flow: FlowDocument = {
  label: 'A flow',
  triggers: [
    {
      id: 'start',
      on: { event: 'thing.happened' },
      steps: [
        action('first'),
        {
          id: 'choose',
          type: 'branch',
          branches: [
            {
              label: 'yes',
              when: { all: [{ path: '$.steps.first.ok', op: 'equals', value: true }] },
              steps: [action('a'), action('b', { of: '$.steps.a.text', why: 'As {{ $.steps.a.text }} and {{ $.steps.first.text }}' })],
            },
            { label: 'no', when: { code: 'event.n > 1' }, steps: [action('c')] },
          ],
          else: [action('d')],
        },
        action('after'),
      ],
    },
    { id: 'daily', on: { schedule: '0 9 * * *' }, steps: [action('other')] },
  ],
};

/** The flow in one line, which says where everything is */
function drawn(document: FlowDocument): string {
  const list = (steps: FlowStep[]): string =>
    steps
      .map((step) =>
        step.type === 'branch'
          ? `${step.id}[${[...step.branches.map(({ steps }) => list(steps)), ...(step.else ? [`else ${list(step.else)}`] : [])].join('|')}]`
          : step.id,
      )
      .join(' ');
  return document.triggers.map(({ id, steps }) => `${id}: ${list(steps)}`).join('; ');
}

const START = 'start: first choose[a b|c|else d] after; daily: other';

it('is drawn as it is written', () => expect(drawn(flow)).toBe(START));

describe('a step', () => {
  it('is added where it is wanted, under an id of its own', () => {
    const added = addStep(flow, { list: { step: 'choose', branch: 1 }, index: 0 }, { type: 'model', text: 'Hi' }, 'Ask the agent!');
    expect(added.id).toBe('ask-the-agent');
    expect(drawn(added.document)).toBe('start: first choose[a b|ask-the-agent c|else d] after; daily: other');

    const again = addStep(added.document, { list: { trigger: 'daily' }, index: 1 }, { type: 'model', text: 'Hi' }, 'Ask the agent!');
    expect(again.id).toBe('ask-the-agent-2');
    expect(drawn(again.document)).toBe('start: first choose[a b|ask-the-agent c|else d] after; daily: other ask-the-agent-2');
  });

  it('never takes the id of a trigger, or of a step in another branch', () => {
    const place = { list: { trigger: 'start' }, index: 0 };
    expect(addStep(flow, place, { type: 'action' }, 'daily').id).toBe('daily-2');
    expect(addStep(flow, place, { type: 'action' }, 'c').id).toBe('c-2');
  });

  it('is changed by the id it was given a moment ago', () => {
    const { document, id } = addStep(flow, { list: { trigger: 'start' }, index: 0 }, { type: 'action' }, 'New');
    const step = findStep(patchStep(document, id, { action: 'my/other', label: 'Mine' }), id)?.step;
    expect(step).toEqual({ id, type: 'action', action: 'my/other', label: 'Mine' });
  });

  it('loses what is taken off it, rather than keeping it empty', () => {
    const named = patchStep(flow, 'a', { label: 'Mine' });
    expect(patchStep(named, 'a', { label: undefined })).toEqual(flow);
    expect(Object.keys(findStep(patchStep(named, 'a', { label: undefined }), 'a')!.step)).not.toContain('label');
  });

  it('is given one value without touching the others, and keeps nothing for one that is taken back', () => {
    const given = patchParam(flow, 'b', 'params', 'why', 'Because');
    expect(findStep(given, 'b')!.step).toEqual(action('b', { of: '$.steps.a.text', why: 'Because' }));
    const less = patchParam(patchParam(given, 'b', 'params', 'why', undefined), 'b', 'fallbacks', 'of', 'nothing');
    expect(findStep(less, 'b')!.step).toEqual({ ...action('b', { of: '$.steps.a.text' }), fallbacks: { of: 'nothing' } });
    expect(findStep(patchParam(patchParam(less, 'b', 'params', 'of', undefined), 'b', 'fallbacks', 'of', undefined), 'b')!.step).toEqual(
      action('b'),
    );
    expect(findStep(patchParam(flow, 'a', 'params', 'why', false), 'a')!.step).toEqual(action('a', { why: false }));
  });

  it('goes with everything in its branches', () => {
    expect(drawn(removeStep(flow, 'choose'))).toBe('start: first after; daily: other');
    expect(drawn(removeStep(flow, 'c'))).toBe('start: first choose[a b||else d] after; daily: other');
    expect(removeStep(flow, 'nothing')).toBe(flow);
  });

  it.each([
    ['later in its list', 'first', { list: { trigger: 'start' }, index: 3 }, 'start: choose[a b|c|else d] after first; daily: other'],
    ['earlier in its list', 'after', { list: { trigger: 'start' }, index: 0 }, 'start: after first choose[a b|c|else d]; daily: other'],
    ['into a branch', 'first', { list: { step: 'choose', branch: 0 }, index: 1 }, 'start: choose[a first b|c|else d] after; daily: other'],
    ['into else', 'b', { list: { step: 'choose', branch: 'else' }, index: 0 }, 'start: first choose[a|c|else b d] after; daily: other'],
    ['out of a branch', 'c', { list: { trigger: 'start' }, index: 1 }, 'start: first c choose[a b||else d] after; daily: other'],
    ['to another trigger', 'choose', { list: { trigger: 'daily' }, index: 0 }, 'start: first after; daily: choose[a b|c|else d] other'],
  ] as const)('is moved %s', (_where, id, place, expected) => {
    expect(drawn(moveStep(flow, id, place))).toBe(expected);
  });

  it('stays where it is rather than going into itself, or nowhere', () => {
    expect(moveStep(flow, 'choose', { list: { step: 'choose', branch: 0 }, index: 0 })).toBe(flow);
    expect(moveStep(flow, 'first', { list: { step: 'choose', branch: 7 }, index: 0 })).toBe(flow);
    expect(moveStep(flow, 'first', { list: { trigger: 'gone' }, index: 0 })).toBe(flow);
  });

  it('that would go where it is leaves nothing to undo', () => {
    for (const index of [1, 2]) expect(moveStep(flow, 'choose', { list: { trigger: 'start' }, index })).toBe(flow);
  });

  it('is copied after itself, and what reads a step in the copy reads the copy', () => {
    const copy = duplicateStep(flow, 'choose')!;
    expect(copy.id).toBe('choose-2');
    expect(drawn(copy.document)).toBe('start: first choose[a b|c|else d] choose-2[a-2 b-2|c-2|else d-2] after; daily: other');
    expect(findStep(copy.document, 'b-2')?.step).toMatchObject({
      params: { of: '$.steps.a-2.text', why: 'As {{ $.steps.a-2.text }} and {{ $.steps.first.text }}' },
    });
    expect(idsOf(copy.document).size).toBe(stepsOf(copy.document).length + copy.document.triggers.length);
  });
});

describe('a step moved with the keyboard', () => {
  /** Every place `keys` take a step to */
  function walk(id: string, direction: 'up' | 'down'): string[] {
    const seen: string[] = [];
    let document = flow;
    for (let place = placeBeside(document, id, direction); place; place = placeBeside(document, id, direction)) {
      document = moveStep(document, id, place);
      seen.push(drawn(document).replace('; daily: other', ''));
    }
    return seen;
  }

  it('goes down past its neighbours, through a branch, and out at the end', () => {
    expect(walk('first', 'down')).toEqual([
      'start: choose[first a b|c|else d] after',
      'start: choose[a first b|c|else d] after',
      'start: choose[a b first|c|else d] after',
      'start: choose[a b|c|else d] first after',
      'start: choose[a b|c|else d] after first',
    ]);
  });

  it('goes up the same way, through the last branch', () => {
    expect(walk('after', 'up')).toEqual([
      'start: first choose[a b|c|else d after]',
      'start: first choose[a b|c|else after d]',
      'start: first after choose[a b|c|else d]',
      'start: after first choose[a b|c|else d]',
    ]);
  });

  it('goes sideways to the branch beside its own', () => {
    expect(placeInBranchBeside(flow, 'b', 'right')).toEqual({ list: { step: 'choose', branch: 1 }, index: 1 });
    expect(placeInBranchBeside(flow, 'c', 'right')).toEqual({ list: { step: 'choose', branch: 'else' }, index: 0 });
    expect(placeInBranchBeside(flow, 'b', 'left')).toBeUndefined();
    expect(placeInBranchBeside(flow, 'first', 'right')).toBeUndefined();
  });
});

describe('a branch', () => {
  it('is added, changed, moved and taken away without touching the others', () => {
    const added = addBranch(flow, 'choose', { label: 'maybe', when: { any: [] }, steps: [action('e')] });
    expect(drawn(added)).toBe('start: first choose[a b|c|e|else d] after; daily: other');
    expect(drawn(moveBranch(added, 'choose', 2, 0))).toBe('start: first choose[e|a b|c|else d] after; daily: other');
    expect(drawn(removeBranch(added, 'choose', 0))).toBe('start: first choose[c|e|else d] after; daily: other');
    expect(moveBranch(flow, 'choose', 0, 5)).toEqual(flow);

    const renamed = findStep(patchBranch(flow, 'choose', 1, { label: undefined, when: { any: [] } }), 'choose')?.step;
    expect(renamed).toMatchObject({ branches: [{ label: 'yes' }, { when: { any: [] } }] });
    expect(renamed).not.toMatchObject({ branches: [{}, { label: 'no' }] });
  });
});

describe('a trigger', () => {
  it('is added, changed, moved and taken away', () => {
    const { document, id } = addTrigger(flow, { on: { event: 'x' }, steps: [] }, 'When x');
    expect(id).toBe('when-x');
    expect(moveTrigger(document, id, 0).triggers.map((trigger) => trigger.id)).toEqual(['when-x', 'start', 'daily']);
    expect(removeTrigger(document, id)).toEqual(flow);
    expect(patchTrigger(flow, 'daily', { overlap: 'skip' }).triggers[1]).toMatchObject({ overlap: 'skip', on: { schedule: '0 9 * * *' } });
  });

  it('is copied with its steps, under ids of their own', () => {
    const copy = duplicateTrigger(flow, 'start')!;
    expect(drawn(copy.document)).toBe(
      'start: first choose[a b|c|else d] after; start-2: first-2 choose-2[a-2 b-2|c-2|else d-2] after-2; daily: other',
    );
    expect(findStep(copy.document, 'choose-2')?.step).toMatchObject({
      branches: [{ when: { all: [{ path: '$.steps.first-2.ok' }] } }, { when: { code: 'event.n > 1' } }],
    });
  });
});

describe('a card', () => {
  it('is moved, copied and taken away the same, whether it is a trigger or a step', () => {
    expect(drawn(moveCard(flow, 'daily', 'up')!)).toBe('daily: other; start: first choose[a b|c|else d] after');
    expect(drawn(moveCard(flow, 'a', 'right')!)).toBe('start: first choose[b|a c|else d] after; daily: other');
    expect(drawn(moveCard(flow, 'first', 'down')!)).toBe('start: choose[first a b|c|else d] after; daily: other');
    expect(['daily', 'other'].map((id) => duplicateCard(flow, id)!.id)).toEqual(['daily-2', 'other-2']);
    expect(drawn(removeCard(removeCard(flow, 'daily'), 'choose'))).toBe('start: first after');
  });

  it.each([
    ['daily', 'down'],
    ['start', 'up'],
    ['daily', 'left'],
    ['first', 'up'],
    ['first', 'right'],
  ] as const)('%s has nowhere to go %s', (id, direction) => expect(moveCard(flow, id, direction)).toBeUndefined());
});

it('what an event carries is read by the steps that name it, and by a flow they run', () => {
  const reads = (...steps: FlowStep[]) => readsEvent({ steps });
  expect(reads(action('a', { of: '$.event.title' }))).toBe(true);
  expect(
    reads({ id: 'a', type: 'branch', branches: [{ when: { all: [] }, steps: [{ id: 'b', type: 'action', code: 'return event' }] }] }),
  ).toBe(true);
  expect(reads({ id: 'a', type: 'run-flow' })).toBe(true);
  expect(reads(action('a', { of: '$.steps.b.text', why: 'Eventually' }))).toBe(false);
  expect(reads()).toBe(false);
});

describe('the steps before a step', () => {
  const before = (id: string) => stepsBefore(flow, id).map(({ step, isCertain }) => (isCertain ? step.id : `${step.id}?`));

  it('are those of its own list and of the lists around it', () => {
    expect(before('first')).toEqual([]);
    expect(before('b')).toEqual(['first', 'a']);
    expect(before('d')).toEqual(['first']);
    expect(before('other')).toEqual([]);
  });

  it('hold the ones in a branch that ended, which may not have run', () => {
    expect(before('after')).toEqual(['first', 'choose', 'a?', 'b?', 'c?', 'd?']);
  });
});

it('no edit changes the document it was given', () => {
  const kept = structuredClone(flow);
  duplicateStep(flow, 'choose');
  moveStep(flow, 'first', { list: { step: 'choose', branch: 0 }, index: 1 });
  patchBranch(flow, 'choose', 0, { label: 'other' });
  expect(flow).toEqual(kept);
});
