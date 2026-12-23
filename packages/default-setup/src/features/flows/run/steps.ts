// What the steps that do something do: run an action, ask a model, or run what a pack added.
import type { ActionStep, ModelStep, ParamSchema, PromptMessage, ScriptServices } from '@apackdev/sdk/define';
import { isModelId, type ModelId } from '@apackdev/sdk/models';
import { isPlainObject } from '@apackdev/sdk/utils/pure';
import { NO_PARAMS } from '#features/scripts/model/params.ts';
import { runScript, type RunnableScript } from '#features/scripts/run/run.ts';
import { isPackStep } from '../model/catalog.ts';
import type { FlowData } from '../model/paths.ts';
import { asText, resolveParams, resolveValue } from '../model/values.ts';
import type { LeafStep, StepScope } from './runner.ts';

/** What a model step asks when it names none */
export const DEFAULT_MODEL: ModelId = 'anthropic:claude-opus-5';

/** What a step may run, as it is now, and what that may use */
export interface StepTools {
  /** An action or a prompt by its id. `output` is what a prompt has the model answer with */
  script(id: string): (RunnableScript & { output?: ParamSchema }) | undefined;
  /** What a pack added, by `<pack>/<type>` */
  packStep(type: string): RunnableScript | undefined;
  /** The app's services, for code that `source` names in the log */
  servicesFor(source: string): ScriptServices;
}

export function performStep(step: LeafStep, data: FlowData, scope: StepScope, tools: StepTools): Promise<unknown> {
  if (step.type === 'model') return askModel(step, data, scope, tools);
  if (!isPackStep(step)) return act(step, data, scope, tools);
  const added = tools.packStep(step.type);
  if (!added) throw new Error('The pack it comes from is off, or gone');
  return run(added, resolveParams(step, data), scope, tools);
}

function act(step: ActionStep, data: FlowData, scope: StepScope, tools: StepTools): Promise<unknown> {
  if (step.code !== undefined) {
    // Its params are the whole run so far, which the run's other steps show already
    return runScript(
      { kind: 'action', label: step.label || 'Run code', params: NO_PARAMS, code: step.code },
      { ...data },
      tools.servicesFor,
      scope,
    );
  }
  if (!step.action) throw new Error('No action was chosen');
  const action = tools.script(step.action);
  if (!action) throw new Error('Its action is gone');
  return run(action, resolveParams(step, data), scope, tools);
}

function run(script: RunnableScript, params: Record<string, unknown>, scope: StepScope, tools: StepTools): Promise<unknown> {
  scope.given(params);
  return runScript(script, params, tools.servicesFor, scope);
}

async function askModel(step: ModelStep, data: FlowData, scope: StepScope, tools: StepTools): Promise<unknown> {
  const { model = DEFAULT_MODEL, temperature, maxTokens } = step;
  if (!isModelId(model)) throw new Error(`"${model}" is no model: name one as provider:model, like ${DEFAULT_MODEL}`);
  const prompt = step.prompt ? tools.script(step.prompt) : undefined;
  if (step.prompt && !prompt) throw new Error('Its prompt is gone');
  const answer = prompt ? await run(prompt, resolveParams(step, data), scope, tools) : resolveValue(step.text, data);

  const messages = messagesOf(answer);
  const system = [
    asText(resolveValue(step.system, data)),
    ...messages.filter(({ role }) => role === 'system').map(({ content }) => content),
  ];
  const instructions = system.filter((text) => text.trim()).join('\n\n');
  const asked = messages.flatMap(({ role, content }) => (role === 'system' ? [] : [{ role, content }]));
  if (!asked.some(({ content }) => content.trim())) throw new Error('There is nothing to ask the model');
  scope.given({ model, ...(instructions && { instructions }), ask: asked.length === 1 ? asked[0]!.content : asked });

  const {
    text,
    output,
    usage,
    finishReason,
    warnings = [],
  } = await tools.servicesFor(`model:${step.label || 'Ask a model'}`).inference.generateText({
    model,
    messages: asked,
    abortSignal: scope.signal,
    ...(instructions && { instructions }),
    ...(temperature !== undefined && { temperature }),
    ...(maxTokens !== undefined && { maxOutputTokens: maxTokens }),
    ...(prompt?.output && { output: { type: 'object', schema: withoutNotes(prompt.output) as object } }),
  });
  return {
    text,
    ...(prompt?.output && { output }),
    usage,
    finishReason,
    // What the provider left out of what it was asked, such as a temperature
    ...(warnings.length > 0 && { warnings }),
  };
}

/** What a prompt answered, or a text that was written, as the messages it stands for */
function messagesOf(answer: unknown): PromptMessage[] {
  if (Array.isArray(answer) && answer.length > 0 && answer.every(isMessage)) return answer;
  if (typeof answer === 'object' && answer !== null) throw new Error('A prompt answers a text, or a list of messages: { role, content }');
  return [{ role: 'user', content: asText(answer) }];
}

const isMessage = (value: unknown): value is PromptMessage =>
  isPlainObject(value) && ['system', 'user', 'assistant'].includes(value.role as string) && typeof value.content === 'string';

/** A schema without what only the app's forms read, which a provider may refuse */
function withoutNotes(schema: unknown, isNames = false): unknown {
  if (Array.isArray(schema)) return schema.map((item) => withoutNotes(item));
  if (!isPlainObject(schema)) return schema;
  const kept = Object.entries(schema).filter(([key]) => isNames || !key.startsWith('x-'));
  return Object.fromEntries(kept.map(([key, value]) => [key, withoutNotes(value, key === 'properties' && !isNames)]));
}
