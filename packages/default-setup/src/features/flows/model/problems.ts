// What keeps a flow from working, found without running it and shown on the card it is about. A flow with problems can
// still be saved, and turned on: a step that can't run says the same thing when it is reached.
import type { FlowComparison, FlowCondition, FlowDocument, FlowStep, FlowTrigger } from '@apackdev/sdk/define';
import { labelOf } from '#features/scripts/model/params.ts';
import { paramsTakenBy, payloadOf, scriptOf, stepInWords, triggerInWords, type FlowCatalog } from './catalog.ts';
import { COMPARISON_WORDS } from './comparisons.ts';
import { branchName, findStep, stepsBefore, stepsOf } from './document.ts';
import { problemWithCron } from './schedule.ts';
import { mayHold, resultOf } from './shapes.ts';
import { pathIn, pathsIn } from './values.ts';

export interface FlowProblem {
  /** The trigger or the step it is about */
  id: string;
  text: string;
  /** The param it is about, where it is about one */
  param?: string;
}

export function problemsOf(document: FlowDocument, catalog: FlowCatalog): FlowProblem[] {
  return [
    ...document.triggers.flatMap(({ id, on }) => inTrigger(on).map((text) => ({ id, text }))),
    ...stepsOf(document).flatMap(({ step }) => [
      ...inStep(step, catalog).map((problem) => ({ id: step.id, ...problem })),
      ...pathsRead(step).flatMap((path) => {
        const text = problemWithPath(path, step.id, document, catalog);
        return text ? [{ id: step.id, text }] : [];
      }),
    ]),
  ];
}

function inTrigger(on: FlowTrigger['on']): string[] {
  if ('event' in on) return on.event === '' ? ['Choose an event'] : [];
  const problem = problemWithCron(on.schedule);
  return problem ? [`The schedule isn't valid: ${problem}`] : [];
}

type Found = Omit<FlowProblem, 'id'>;

function inStep(step: FlowStep, catalog: FlowCatalog): Found[] {
  switch (step.type) {
    case 'action':
      if (step.code !== undefined) return step.code.trim() === '' ? [{ text: 'Enter some code' }] : [];
      if (!step.action) return [{ text: 'Choose an action' }];
      return scriptOf(catalog, step) ? inParams(step, catalog) : [{ text: 'The action no longer exists. Choose another' }];
    case 'model':
      if (step.prompt) return scriptOf(catalog, step) ? inParams(step, catalog) : [{ text: 'The prompt no longer exists. Choose another' }];
      return step.text?.trim() ? [] : [{ text: 'Enter what to ask, or choose a prompt' }];
    case 'branch':
      if (step.branches.length === 0) return [{ text: 'Add a branch' }];
      return step.branches.flatMap((branch, index) =>
        isSaid(branch.when) ? [] : [{ text: `Add a condition to "${branchName(branch, index)}"` }],
      );
    case 'run-flow': {
      if (!step.flow) return [{ text: 'Choose a flow' }];
      const flow = catalog.flows.find(({ id }) => id === step.flow);
      if (!flow) return [{ text: 'The flow no longer exists. Choose another' }];
      return step.trigger && !flow.triggers.some(({ id }) => id === step.trigger)
        ? [{ text: 'The trigger no longer exists. Choose another' }]
        : [];
    }
    default:
      return scriptOf(catalog, step) ? inParams(step, catalog) : [{ text: 'Its pack is turned off or removed' }];
  }
}

function inParams(step: Extract<FlowStep, { params?: unknown }>, catalog: FlowCatalog): Found[] {
  const { properties, required = [] } = paramsTakenBy(catalog, step);
  const isGiven = (name: string) => [step.params?.[name], step.fallbacks?.[name]].some((value) => value !== undefined && value !== '');
  return required
    .filter((name) => !isGiven(name))
    .map((name) => ({ text: `"${labelOf(name, properties[name] ?? {})}" is required`, param: name }));
}

/** Whether a condition is written: an unfinished one is never true */
function isSaid(when: FlowCondition): boolean {
  if ('code' in when) return when.code.trim() !== '';
  const comparisons = 'all' in when ? when.all : when.any;
  const isWhole = ({ path, op, value }: FlowComparison) => path.trim() !== '' && (COMPARISON_WORDS[op].alone || value !== undefined);
  return comparisons.length > 0 && comparisons.every(isWhole);
}

/** The paths a step itself reads, not those of the steps in its branches */
function pathsRead(step: FlowStep): string[] {
  if (step.type === 'branch') {
    return step.branches.flatMap(({ when }) => {
      if ('code' in when) return [];
      return ('all' in when ? when.all : when.any).flatMap(({ path, value }) => [
        ...(path.trim() === '' ? [] : [path.trim()]),
        ...pathsIn(value),
      ]);
    });
  }
  if (step.type === 'run-flow') return pathsIn(step.event);
  const { params, fallbacks } = step;
  return pathsIn(step.type === 'model' ? [params, fallbacks, step.text, step.system] : [params, fallbacks]);
}

function problemWithPath(path: string, at: string, document: FlowDocument, catalog: FlowCatalog): string | undefined {
  const [root, ...rest] = pathIn(path) ?? [];
  const before = stepsBefore(document, at);
  switch (root) {
    case undefined:
      return `"${path}" isn't a valid path. Start with $.event, $.steps or $.last`;
    case 'event': {
      const { on } = findStep(document, at)!.trigger;
      return mayHold(payloadOf(catalog, on), rest) ? undefined : `"${triggerInWords(catalog, on)}" has no ${rest.join('.')}`;
    }
    case 'steps': {
      const [id, ...within] = rest;
      if (id === undefined) return undefined;
      const read = before.find(({ step }) => step.id === id)?.step;
      if (!read) return `No step with the ID ${id} runs before this one`;
      return mayHold(resultOf(catalog, read), within)
        ? undefined
        : `The result of "${stepInWords(catalog, read)}" has no ${within.join('.')}`;
    }
    case 'last':
      return before.length > 0 ? undefined : 'No step runs before this one';
    case 'flow':
      return undefined;
  }
}
