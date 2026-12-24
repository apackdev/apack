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
    expect(found(flow([], { event: '' }))).toEqual(['start: Choose an event']);
    expect(found(flow([], { event: 'my.own' }))).toEqual([]);
    expect(found(flow([], { schedule: 'at nine' }))).toEqual([expect.stringMatching(/^start: The schedule isn't valid: /)]);
    expect(found(flow([], { schedule: '0 0 31 2 *' }))).toEqual(["start: The schedule isn't valid: It never runs"]);
  });
});

describe('a step', () => {
  it.each<[string, object]>([
    ['Choose an action', { type: 'action' }],
    ['The action no longer exists. Choose another', { type: 'action', action: 'my-pack/gone' }],
    ['Enter some code', { type: 'action', code: ' ' }],
    ['Enter what to ask, or choose a prompt', { type: 'model', text: '' }],
    ['The prompt no longer exists. Choose another', { type: 'model', prompt: 'my-pack/gone' }],
    ['Add a branch', { type: 'branch', branches: [] }],
    ['Add a condition to "Branch 1"', { type: 'branch', branches: [{ when: { all: [] }, steps: [] }] }],
    ['Add a condition to "Loud"', { type: 'branch', branches: [{ label: 'Loud', when: { code: '' }, steps: [] }] }],
    ['Add a condition to "Branch 1"', { type: 'branch', branches: [when('$.event.title', 'equals')] }],
    ['Choose a flow', { type: 'run-flow' }],
    ['The flow no longer exists. Choose another', { type: 'run-flow', flow: 'Flow-9' }],
    ['The trigger no longer exists. Choose another', { type: 'run-flow', flow: 'Flow-2', trigger: 'gone' }],
    ['Its pack is turned off or removed', { type: 'other-pack/wait' }],
  ])('%s', (text, step) => {
    expect(found(flow([step]))).toEqual([`step-0: ${text}`]);
  });

  it('is given what its action needs, by a value or what to use without one', () => {
    const problems = (params?: object, fallbacks?: object) =>
      problemsOf(flow([{ type: 'action', action: 'my-pack/notify', params, fallbacks }]), catalog);
    const needed = [{ id: 'step-0', text: '"Title" is required', param: 'title' }];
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
    ['$.evnt.title', `"$.evnt.title" isn't a valid path. Start with $.event, $.steps or $.last`],
    ['$.steps.gone.text', 'No step with the ID gone runs before this one'],
    ['$.steps.step-1.text', 'No step with the ID step-1 runs before this one'],
    ['$.steps.step-2.text', 'No step with the ID step-2 runs before this one'],
    ['$.event.data.title', '"A page was created" has no data.title'],
    ['$.steps.step-0.title', 'The result of "Notify me" has no title'],
  ])('%s', (path, text) => {
    expect(reading(path)).toEqual([`step-1: ${text}`]);
  });

  it('once what starts the flow is something else, which carries other things', () => {
    const steps = [{ type: 'model', text: 'About {{ $.event.title }} on {{ $.event.date }}' }];
    expect(found(flow(steps, { schedule: '0 * * * *' }))).toEqual(['step-0: "Every hour at :00" has no title']);
  });

  it('wherever it is: in a condition, in an event for another flow, or for want of a step before', () => {
    expect(found(flow([{ type: 'branch', branches: [when('$.steps.gone', 'empty'), when('$.event', 'equals', '$.steps.lost')] }]))).toEqual(
      ['step-0: No step with the ID gone runs before this one', 'step-0: No step with the ID lost runs before this one'],
    );
    expect(found(flow([{ type: 'run-flow', flow: 'Flow-2', event: { deep: ['$.last.text'] } }]))).toEqual([
      'step-0: No step runs before this one',
    ]);
  });
});
