import type { FlowDocument, FlowStep, FlowTrigger } from '@apackdev/sdk/define';
import { describe, expect, it } from 'vitest';
import { problemsOf } from '#features/flows/model/problems.ts';
import { catalog } from '../../../_support/flow-catalog.ts';

const flow = (steps: object[], on: FlowTrigger['on'] = { event: 'page.created' }): FlowDocument => ({
  label: 'Mine',
  triggers: [{ id: 'start', on, steps: steps.map((step, index) => ({ id: `step-${index}`, ...step })) as FlowStep[] }],
});
const found = (document: FlowDocument) => problemsOf(document, catalog).map(({ id, text }) => `${id}: ${text}`);
const when = (path: string, op: string, value?: unknown) => ({ when: { all: [{ path, op, value }] }, steps: [] });

it('a flow that can run has none', () => {
  const document = flow([
    { type: 'action', action: 'my-pack/notify', params: { title: 'Hi {{ $.event.title }}' } },
    { type: 'model', text: 'About {{ $.steps.step-0.seen }}', system: '$.last' },
    { type: 'model', prompt: 'my-pack/summary', params: {}, fallbacks: { text: 'Nothing' } },
    { type: 'branch', branches: [when('$.last', 'empty'), { when: { code: 'true' }, steps: [] }] },
    { type: 'run-flow', flow: 'Flow-2', trigger: 'start', event: { a: '$.event.by.name' } },
    { type: 'my-pack/wait', params: { seconds: 0 } },
    { type: 'action', code: 'return 1;' },
  ]);
  expect(found(document)).toEqual([]);
});

describe('a trigger', () => {
  it('has to be started by something', () => {
    expect(found(flow([], { event: '' }))).toEqual(['start: Choose what starts it']);
    expect(found(flow([], { event: 'my.own' }))).toEqual([]);
    expect(found(flow([], { schedule: 'at nine' }))).toEqual([expect.stringMatching(/^start: This is no schedule: /)]);
    expect(found(flow([], { schedule: '0 0 31 2 *' }))).toEqual(['start: This is no schedule: It never comes']);
  });
});

describe('a step', () => {
  it.each<[string, object]>([
    ['Choose an action', { type: 'action' }],
    ['Its action is gone: choose another', { type: 'action', action: 'my-pack/gone' }],
    ['Write what it does', { type: 'action', code: ' ' }],
    ['Write what to ask, or choose a prompt', { type: 'model', text: '' }],
    ['Its prompt is gone: choose another', { type: 'model', prompt: 'my-pack/gone' }],
    ['Add a branch', { type: 'branch', branches: [] }],
    ['Say when "Branch 1" is taken', { type: 'branch', branches: [{ when: { all: [] }, steps: [] }] }],
    ['Say when "Loud" is taken', { type: 'branch', branches: [{ label: 'Loud', when: { code: '' }, steps: [] }] }],
    ['Say when "Branch 1" is taken', { type: 'branch', branches: [when('$.event.title', 'equals')] }],
    ['Choose a flow', { type: 'run-flow' }],
    ['Its flow is gone: choose another', { type: 'run-flow', flow: 'Flow-9' }],
    ['The part of the flow it runs is gone', { type: 'run-flow', flow: 'Flow-2', trigger: 'gone' }],
    ['The pack it comes from is off, or gone', { type: 'other-pack/wait' }],
  ])('%s', (text, step) => {
    expect(found(flow([step]))).toEqual([`step-0: ${text}`]);
  });

  it('is given what its action needs, by a value or what to use without one', () => {
    const problems = (params?: object, fallbacks?: object) =>
      problemsOf(flow([{ type: 'action', action: 'my-pack/notify', params, fallbacks }]), catalog);
    const needed = [{ id: 'step-0', text: '"Title" is needed', param: 'title' }];
    expect(problems()).toEqual(needed);
    expect(problems({ title: '', text: 'x' })).toEqual(needed);
    expect(problems({ title: 'x' })).toEqual([]);
    expect(problems({}, { title: 'x' })).toEqual([]);
  });
});

describe('a path that leads nowhere is told of', () => {
  const reading = (path: string) =>
    found(
      flow([
        { type: 'action', action: 'my-pack/notify', params: { title: 'a' } },
        { type: 'model', text: `About {{ ${path} }}` },
        { type: 'model', text: 'b' },
      ]),
    );

  it.each([
    ['$.evnt.title', '$.evnt.title leads nowhere: start with $.event, $.steps or $.last'],
    ['$.steps.gone.text', 'No step called gone runs before this one'],
    ['$.steps.step-1.text', 'No step called step-1 runs before this one'],
    ['$.steps.step-2.text', 'No step called step-2 runs before this one'],
    ['$.event.data.title', '"A page was created" carries no data.title'],
    ['$.steps.step-0.title', '"Notify me" answers no title'],
  ])('%s', (path, text) => {
    expect(reading(path)).toEqual([`step-1: ${text}`]);
  });

  it('once what starts the flow is something else, which carries other things', () => {
    const steps = [{ type: 'model', text: 'About {{ $.event.title }} on {{ $.event.date }}' }];
    expect(found(flow(steps, { schedule: '0 9 * * *' }))).toEqual(['step-0: "Every day at 09:00" carries no title']);
  });

  it('wherever it is: in a condition, in an event for another flow, or for want of a step before', () => {
    expect(found(flow([{ type: 'branch', branches: [when('$.steps.gone', 'empty'), when('$.event', 'equals', '$.steps.lost')] }]))).toEqual(
      ['step-0: No step called gone runs before this one', 'step-0: No step called lost runs before this one'],
    );
    expect(found(flow([{ type: 'run-flow', flow: 'Flow-2', event: { deep: ['$.last.text'] } }]))).toEqual([
      'step-0: No step runs before this one',
    ]);
  });
});
