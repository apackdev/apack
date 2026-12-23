// The fields that a step's code is written in, over a stand-in for Monaco (`_support/monaco.ts`)
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Component } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import ActionForm from '#extensions/steps/action/form.vue';
import SwitchForm from '#extensions/steps/switch/form.vue';
import TransformForm from '#extensions/steps/transform/form.vue';
import { fakeMonaco } from '../../_support/monaco.ts';
import { mount, unmountAll } from '../../_support/page.ts';

const load = vi.hoisted(() => ({ monaco: undefined as unknown }));
vi.mock('@apackdev/ui/monaco/load', () => ({ loadMonaco: async () => load.monaco }));

let fake: ReturnType<typeof fakeMonaco>;
beforeEach(() => {
  startFeTestRuntime({ catalog: { dsl: () => [], subscribe: () => () => {} } as never });
  fake = fakeMonaco();
  load.monaco = fake.monaco;
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
});

/** Draws the form of a step, and answers what each of its fields declares `params` to be */
async function open(form: Component, node: Record<string, unknown>, fields = 1) {
  await mount(form, { node: { id: 'node-1', label: 'Step', ...node } });
  await vi.waitFor(() => expect(fake.editors).toHaveLength(fields));
  return [...fake.libs.values()].map((scope) => scope.match(/const params: (.*);/)?.[1]);
}

const RUN = "event: _dsl.ExecutionEvent; steps: _dsl.StepRun[]; lastStep: Omit<_dsl.StepRun, 'timestamp'> | undefined; [name: string]: any";
const withoutQuotes = (params: string | undefined) => params?.replace(/"(\w+)":/g, '$1:');

it("tells a step's code what it has in params: the run so far, or what was picked for it", async () => {
  const [action] = await open(ActionForm, { type: 'action', mode: 'code', actionFn: 'return 1' });
  expect(withoutQuotes(action)).toBe(`{ ${RUN} }`);
  unmountAll();

  const [transform] = await open(TransformForm, { type: 'transform', script: 'return 1' }, 2);
  expect(withoutQuotes(transform)).toBe('{ input: any; [name: string]: any }');
});

it('gives a branch the value of its key, or the run so far when it has none', async () => {
  const branch = (key: string) => ({ mode: 'code', code: 'return true', predicate: { key, operator: 'equals' } });
  const declared = await open(SwitchForm, { type: 'switch', conditions: [branch('$.lastStep.result'), branch('')] }, 2);
  expect(declared.map(withoutQuotes)).toEqual(['{ value: any; [name: string]: any }', `{ ${RUN} }`]);
});

it('leaves nothing of a removed branch to undo in the ones after it', async () => {
  const branch = (code: string) => ({ mode: 'code', code, predicate: { key: '', operator: 'equals' } });
  await open(SwitchForm, { type: 'switch', conditions: [branch('first'), branch('second')] }, 2);
  document.querySelector<HTMLElement>('[title="Remove branch"]')!.click();
  await vi.waitFor(() => expect(fake.models.filter((model) => !model.disposed)).toHaveLength(1));
  const [left] = fake.models.filter((model) => !model.disposed);
  expect(left!.getValue()).toBe('second');
  expect(left!.undone).toEqual([]);
});
