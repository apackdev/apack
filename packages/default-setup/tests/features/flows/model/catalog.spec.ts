import type { FlowStep } from '@apackdev/sdk/define';
import { describe, expect, it } from 'vitest';
import { SCHEDULED, startInWords, stepInWords, triggerInWords } from '#features/flows/model/catalog.ts';
import { catalog } from '../../../_support/flow-catalog.ts';

describe('a step is called', () => {
  it.each<[string, Omit<FlowStep, 'id'>]>([
    ['Notify me', { type: 'action', action: 'my-pack/notify' }],
    ['Do something', { type: 'action' }],
    ['Do something', { type: 'action', action: 'my-pack/gone' }],
    ['Run code', { type: 'action', code: '' }],
    ['Summary', { type: 'model', prompt: 'my-pack/summary' }],
    ['Ask a model', { type: 'model', text: 'Hi' }],
    ['Choose a branch', { type: 'branch', branches: [] }],
    ['Run Tidy up', { type: 'run-flow', flow: 'Flow-2' }],
    ['Run a flow', { type: 'run-flow' }],
    ['Wait', { type: 'my-pack/wait' }],
    ['other-pack/gone', { type: 'other-pack/gone' }],
    ['By me', { type: 'action', action: 'my-pack/notify', label: 'By me' }],
  ] as Array<[string, Omit<FlowStep, 'id'>]>)('%s', (words, step) => {
    expect(stepInWords(catalog, { ...step, id: 'a' } as FlowStep)).toBe(words);
  });
});

it('a trigger is said as what starts the flow', () => {
  expect(triggerInWords(catalog, { event: 'page.created' })).toBe('A page was created');
  expect(triggerInWords(catalog, { event: 'my.own' })).toBe('my.own');
  expect(triggerInWords(catalog, { event: '' })).toBe('Nothing starts it yet');
  expect(triggerInWords(catalog, { schedule: '0 * * * *' })).toBe('Every hour at :00');
});

it('says what started a run: what happened, the time, a person or another flow', () => {
  const started = (name: string, more = {}) => startInWords(catalog, { event: { name, payload: {} }, ...more });
  expect(started('page.created')).toBe('A page was created');
  expect(started('my.own')).toBe('my.own');
  expect(started(SCHEDULED)).toBe('On its schedule');
  for (const name of ['page.created', SCHEDULED]) {
    expect(startInWords(catalog, { event: { name, payload: {}, isByHand: true } })).toBe('Run by hand');
  }
  expect(started('page.created', { parentId: 'RunNode-1' })).toBe('Run by another flow');
});
