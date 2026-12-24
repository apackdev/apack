import type { FlowStep, ScriptScope, ScriptServices } from '@apackdev/sdk/define';
import { choice, list, number, outputSchema, paramsSchema, text } from '@apackdev/sdk/define';
import { fakeInference, type FakeInferenceReply } from '@apackdev/sdk/testing';
import { describe, expect, it } from 'vitest';
import type { FlowData } from '#features/flows/model/paths.ts';
import type { LeafStep } from '#features/flows/run/runner.ts';
import { performStep, type StepTools } from '#features/flows/run/steps.ts';

const data: FlowData = { event: { title: 'Broken' }, steps: { a: { n: 2 } }, last: { n: 2 }, flow: { id: 'my/flow', label: 'Mine' } };

/** Does one step with the scripts there are, and tells what it was recorded to be given */
function perform(
  step: Record<string, unknown>,
  scripts: Record<string, ReturnType<StepTools['script']>> = {},
  reply: FakeInferenceReply = 'Answered',
) {
  const inference = fakeInference(reply);
  const askedOf: string[] = [];
  const given: Array<Record<string, unknown>> = [];
  const tools: StepTools = {
    script: (id) => scripts[id],
    packStep: (type) => scripts[type],
    servicesFor(source) {
      askedOf.push(source);
      return { inference } as unknown as ScriptServices;
    },
  };
  const scope = { signal: new AbortController().signal, progress() {}, given: (input: Record<string, unknown>) => void given.push(input) };
  const result = (async () => performStep({ id: 'it', ...step } as FlowStep as LeafStep, data, scope, tools))();
  return { result, given, askedOf, calls: inference.calls };
}

const double = { kind: 'action', label: 'Double', params: paramsSchema({ n: number() }), code: 'return { n: params.n * 2 };' } as const;

describe('an action step', () => {
  it('runs its action with what its params lead to, and records them', async () => {
    const { result, given, askedOf } = perform({ type: 'action', action: 'double', params: { n: '$.steps.a.n' } }, { double });
    expect(await result).toEqual({ n: 4 });
    expect(given).toEqual([{ n: 2 }]);
    expect(askedOf).toEqual(['action:Double']);
  });

  it('gives a param that leads nowhere what is to be used instead, and fails without that', async () => {
    const lost = { type: 'action', action: 'double', params: { n: '$.event.gone' } };
    expect(await perform({ ...lost, fallbacks: { n: '5' } }, { double }).result).toEqual({ n: 10 });
    const { result, given } = perform(lost, { double });
    await expect(result).rejects.toThrow('"N" is required');
    expect(given).toEqual([{}]);
  });

  it('runs its own code with everything the flow has so far', async () => {
    const code = 'const { event, steps, last, flow } = params;\nreturn [event.title, steps.a.n, last.n, flow.label];';
    expect(await perform({ type: 'action', code }).result).toEqual(['Broken', 2, 2, 'Mine']);
    await expect(perform({ type: 'action', code: 'return params.gone.x;' }).result).rejects.toThrow(/reading 'x'.*\(line 1\)$/);
  });

  it('fails when its action is gone', async () => {
    await expect(perform({ type: 'action', action: 'gone' }).result).rejects.toThrow('The action no longer exists');
    await expect(perform({ type: 'action' }).result).rejects.toThrow('No action is chosen');
  });
});

describe('a step that a pack added', () => {
  it('runs as an action does', async () => {
    const { params } = double;
    const added = { kind: 'step', label: 'Twice', params, run: (scope: ScriptScope) => ({ n: (scope.params.n as number) * 2 }) } as const;
    const { result, askedOf } = perform({ type: 'my-pack/twice', params: { n: '$.last.n' } }, { 'my-pack/twice': added });
    expect(await result).toEqual({ n: 4 });
    expect(askedOf).toEqual(['step:Twice']);
  });

  it('fails when the pack is off', async () => {
    await expect(perform({ type: 'my-pack/twice' }).result).rejects.toThrow('Its pack is turned off or removed');
  });
});

describe('a model step', () => {
  const summary = {
    kind: 'prompt',
    label: 'Summary',
    params: paramsSchema({ of: text() }),
    code: 'return `Summarise ${params.of}`;',
  } as const;
  const ask = (more: object, prompt: object = {}, reply?: FakeInferenceReply) =>
    perform({ type: 'model', prompt: 'summary', params: { of: '$.event.title' }, ...more }, { summary: { ...summary, ...prompt } }, reply);

  it('asks what is written in it, with its paths read', async () => {
    const step = {
      type: 'model',
      text: 'Why is {{ $.event.title }}?',
      system: 'Answer for {{ $.flow.label }}',
      model: 'openai:gpt-5.2',
      temperature: 0.2,
    };
    const { result, given, calls, askedOf } = perform(step);
    expect(await result).toMatchObject({ text: 'Answered', finishReason: 'stop', usage: { inputTokens: 0 } });
    expect(await result).not.toHaveProperty('output');
    expect(calls).toMatchObject([
      { model: 'openai:gpt-5.2', instructions: 'Answer for Mine', messages: [{ role: 'user', text: 'Why is Broken?' }] },
    ]);
    expect(given).toEqual([{ model: 'openai:gpt-5.2', instructions: 'Answer for Mine', ask: 'Why is Broken?' }]);
    expect(askedOf).toEqual(['model:Ask a model']);
  });

  it('asks what its prompt makes of its params, and the app’s own model when it names none', async () => {
    const { result, given, calls } = ask({});
    await result;
    expect(calls).toMatchObject([{ model: 'anthropic:claude-opus-5', messages: [{ role: 'user', text: 'Summarise Broken' }] }]);
    expect(given).toEqual([{ of: 'Broken' }, { model: 'anthropic:claude-opus-5', ask: 'Summarise Broken' }]);
  });

  it('takes messages from a prompt, and says what they hold for the system with its own', async () => {
    const code = `return [{ role: 'system', content: 'Be brief' }, { role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Yes?' }, { role: 'user', content: params.of }];`;
    const { result, calls } = ask({ system: 'Be kind' }, { code });
    await result;
    expect(calls).toMatchObject([
      {
        instructions: 'Be kind\n\nBe brief',
        messages: [
          { role: 'user', text: 'Hi' },
          { role: 'assistant', text: 'Yes?' },
          { role: 'user', text: 'Broken' },
        ],
      },
    ]);
  });

  it('answers with the fields its prompt asks for', async () => {
    const output = outputSchema({ points: list(text({ label: 'Point' })), tone: choice({ options: { good: 'Good', bad: 'Bad' } }) });
    const reply = JSON.stringify({ points: ['One'], tone: 'bad' });
    expect(await ask({}, { output }, reply).result).toMatchObject({ text: reply, output: { points: ['One'], tone: 'bad' } });
  });

  it.each([
    ['its prompt is gone', { prompt: 'gone' }, {}, 'The prompt no longer exists'],
    ['its prompt fails', {}, { code: 'return params.of.a.b;' }, /reading 'b'.*\(line 1\)$/],
    ['its prompt is not given what it needs', { params: {} }, {}, '"Of" is required'],
    ['its prompt answers something else', {}, { code: 'return { a: 1 };' }, 'A prompt must return text or a list of messages'],
    ['there is nothing to ask', {}, { code: 'return " ";' }, 'There is nothing to ask the model'],
    ['the model is none', { model: 'opus' }, {}, `"opus" isn't a model. Write it as provider:model`],
  ])('fails without asking anything when %s', async (_when, more, prompt, message) => {
    const { result, calls } = ask(more, prompt);
    await expect(result).rejects.toThrow(message);
    expect(calls).toEqual([]);
  });
});
