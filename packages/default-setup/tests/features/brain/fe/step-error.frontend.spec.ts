import { afterEach, expect, it } from 'vitest';
import StepNodeDetails from '#features/brain/fe/components/StepNodeDetails.vue';
import { mount, unmountAll } from '../../../_support/page.ts';

afterEach(unmountAll);

const step = { id: 'RunNode-1', kind: 'step', startedAt: 1 };
/** What the panel says went wrong, or nothing where it says nothing did */
const saidWrong = () =>
  Array.from(document.querySelectorAll('section'))
    .find((section) => section.querySelector('h4')?.textContent?.trim() === 'Runtime Error')
    ?.textContent?.replace('Runtime Error', '')
    .trim();

it.each([
  ['threw', { status: 'failed', result: { error: 'No such model' } }, 'No such model'],
  [
    'reported its error',
    { status: 'failed', result: { error: { message: 'No such model', source: 'llm', phase: 'run' } } },
    'No such modelllmrun',
  ],
  ['answered with an error of its own', { status: 'completed', result: { error: 'nothing to do' } }, undefined],
  ['failed with no error', { status: 'failed', result: undefined }, undefined],
])('says what went wrong with a step that %s', async (_how, ended, text) => {
  await mount(StepNodeDetails, { node: { ...step, ...ended } });
  expect(saidWrong()?.replace(/\s*\n\s*/g, '')).toBe(text);
});
