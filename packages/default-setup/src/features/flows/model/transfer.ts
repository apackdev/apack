// A flow as a file: its JSON, whole, under the id that its runs and other flows know it by.
import {
  COMPARISONS,
  type ActionStep,
  type BranchStep,
  type FlowBranch,
  type FlowComparison,
  type FlowCondition,
  type FlowDefinition,
  type FlowDocument,
  type FlowStep,
  type FlowStepBase,
  type FlowTrigger,
  type ModelStep,
  type PackStep,
  type RunFlowStep,
} from '@apackdev/sdk/define';
import { idAt, listAt, nameAt, numberAt, objectAt, objectsIn, oneOf, optionalAt, textAt } from '#features/scripts/model/parse.ts';
import { stepsOf } from './document.ts';
import { documentOf } from './items.ts';

export const flowFile = (flow: FlowDefinition): string => `${JSON.stringify({ id: flow.id, ...documentOf(flow) }, null, 2)}\n`;

/** The flows in a file. Throws for one that holds anything else, saying what is wrong and where */
export const flowsIn = (text: string): FlowDefinition[] =>
  objectsIn(text).map((flow) => {
    if (flow.code !== undefined) throw new Error('This is a script. Import it in Scripts');
    const document: FlowDefinition = {
      id: idAt('Flow')(flow.id, 'id'),
      label: nameAt(flow.label, 'label'),
      ...optionalAt<Pick<FlowDocument, 'description'>>(flow, '', { description: textAt }),
      triggers: listAt(flow.triggers, 'triggers', triggerAt),
    };
    refuseTwice(document);
    return document;
  });

/** A step's result is found by its id, so of two with one id only one could be read */
function refuseTwice(document: FlowDocument): void {
  const seen = new Set<string>();
  for (const id of [...document.triggers.map((trigger) => trigger.id), ...stepsOf(document).map(({ step }) => step.id)]) {
    if (seen.has(id)) throw new Error(`Two of its triggers or steps have the ID "${id}"`);
    seen.add(id);
  }
}

function triggerAt(value: unknown, at: string): FlowTrigger {
  const trigger = objectAt(value, at);
  return {
    id: nameAt(trigger.id, `${at}.id`),
    on: startAt(trigger.on, `${at}.on`),
    ...optionalAt<Pick<FlowTrigger, 'overlap'>>(trigger, at, { overlap: oneOf(['queue', 'skip', 'parallel']) }),
    steps: listAt(trigger.steps, `${at}.steps`, stepAt),
  };
}

function startAt(value: unknown, at: string): FlowTrigger['on'] {
  const on = objectAt(value, at);
  return on.schedule === undefined ? { event: textAt(on.event, `${at}.event`) } : { schedule: textAt(on.schedule, `${at}.schedule`) };
}

/** What a step of a type has beside what every step has */
type Own<S extends FlowStep> = Omit<S, keyof FlowStepBase | 'type'>;

function stepAt(value: unknown, at: string): FlowStep {
  const step = objectAt(value, at);
  const type = textAt(step.type, `${at}.type`);
  const base: FlowStepBase = {
    id: nameAt(step.id, `${at}.id`),
    ...optionalAt<Pick<FlowStepBase, 'label' | 'onError'>>(step, at, { label: textAt, onError: oneOf(['continue']) }),
  };
  const params = { params: objectAt, fallbacks: objectAt };
  switch (type) {
    case 'action':
      return { ...base, type, ...optionalAt<Own<ActionStep>>(step, at, { action: textAt, code: textAt, ...params }) };
    case 'model': {
      const texts = { model: textAt, prompt: textAt, text: textAt, system: textAt };
      return {
        ...base,
        type,
        ...optionalAt<Own<ModelStep>>(step, at, { ...texts, temperature: numberAt, maxTokens: numberAt, ...params }),
      };
    }
    case 'branch':
      return {
        ...base,
        type,
        branches: listAt(step.branches, `${at}.branches`, branchAt),
        ...optionalAt<Pick<BranchStep, 'else' | 'elseLabel'>>(step, at, {
          else: (steps, place) => listAt(steps, place, stepAt),
          elseLabel: textAt,
        }),
      };
    case 'run-flow':
      return { ...base, type, ...optionalAt<Own<RunFlowStep>>(step, at, { flow: textAt, trigger: textAt, event: (event) => event }) };
    default:
      if (!type.includes('/')) throw new Error(`${at}.type is "${type}", which isn't a kind of step`);
      return { ...base, type: type as PackStep['type'], ...optionalAt<Own<PackStep>>(step, at, params) };
  }
}

function branchAt(value: unknown, at: string): FlowBranch {
  const branch = objectAt(value, at);
  return {
    ...optionalAt<Pick<FlowBranch, 'label'>>(branch, at, { label: textAt }),
    when: conditionAt(branch.when, `${at}.when`),
    steps: listAt(branch.steps, `${at}.steps`, stepAt),
  };
}

function conditionAt(value: unknown, at: string): FlowCondition {
  const { code, any, all } = objectAt(value, at);
  if (code !== undefined) return { code: textAt(code, `${at}.code`) };
  return any === undefined ? { all: listAt(all, `${at}.all`, comparisonAt) } : { any: listAt(any, `${at}.any`, comparisonAt) };
}

function comparisonAt(value: unknown, at: string): FlowComparison {
  const comparison = objectAt(value, at);
  return {
    path: textAt(comparison.path, `${at}.path`),
    op: oneOf(COMPARISONS)(comparison.op, `${at}.op`),
    ...(comparison.value !== undefined && { value: comparison.value }),
  };
}
