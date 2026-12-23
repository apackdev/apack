// A flow's document, read: its steps in order, and where each one is. `edits.ts` changes one.
import type { BranchStep, FlowBranch, FlowDocument, FlowStep, FlowTrigger } from '@apackdev/sdk/define';

/** The part of a flow that runs. A document's label and description say nothing about its steps */
export type Triggers = Pick<FlowDocument, 'triggers'>;

/** A list of steps in a flow: a trigger's, or one branch of a step's */
export type StepList = { trigger: string } | { step: string; branch: number | 'else' };

/** Where a step is, or where one goes: before the one now at `index` */
export interface StepPlace {
  list: StepList;
  index: number;
}

export interface PlacedStep {
  step: FlowStep;
  place: StepPlace;
  trigger: FlowTrigger;
  /** The steps whose branches it is in, the outermost first */
  within: PlacedStep[];
}

/** The lists of steps a step holds: its branches, then what it does when none of them is taken */
export function listsOf(step: FlowStep): Array<{ list: StepList; steps: FlowStep[] }> {
  if (step.type !== 'branch') return [];
  const branches = step.branches.map(({ steps }, branch) => ({ list: { step: step.id, branch } as StepList, steps }));
  return step.else ? [...branches, { list: { step: step.id, branch: 'else' }, steps: step.else }] : branches;
}

/** What a branch is called: by its user, or else by its number */
export const branchName = ({ label }: Pick<FlowBranch, 'label'>, index: number): string => label || `Branch ${index + 1}`;

/** What the steps for when no branch is taken are called */
export const elseName = ({ elseLabel }: Pick<BranchStep, 'elseLabel'>): string => elseLabel || 'Otherwise';

/** Every step of a flow in the order it is read: each before what is in its branches, and that before what follows it */
export function stepsOf({ triggers }: Triggers): PlacedStep[] {
  const read = (steps: FlowStep[], list: StepList, trigger: FlowTrigger, within: PlacedStep[]): PlacedStep[] =>
    steps.flatMap((step, index) => {
      const placed: PlacedStep = { step, place: { list, index }, trigger, within };
      return [placed, ...listsOf(step).flatMap((inner) => read(inner.steps, inner.list, trigger, [...within, placed]))];
    });
  return triggers.flatMap((trigger) => read(trigger.steps, { trigger: trigger.id }, trigger, []));
}

export const findStep = (document: Triggers, id: string): PlacedStep | undefined => stepsOf(document).find(({ step }) => step.id === id);

export const isSameList = (a: StepList, b: StepList): boolean =>
  'trigger' in a ? 'trigger' in b && a.trigger === b.trigger : 'step' in b && a.step === b.step && a.branch === b.branch;

/** The steps of a list, or nothing when the flow has no such list */
export function stepsAt(document: Triggers, list: StepList): FlowStep[] | undefined {
  if ('trigger' in list) return document.triggers.find(({ id }) => id === list.trigger)?.steps;
  const holder = findStep(document, list.step);
  return holder && listsOf(holder.step).find((own) => isSameList(own.list, list))?.steps;
}

/** A step whose result a later one may read. One in a branch that ended before may not have run: that is not `isCertain` */
export interface EarlierStep {
  step: FlowStep;
  isCertain: boolean;
}

/** The steps that may have run before a step does, the first to run first */
export function stepsBefore(document: Triggers, id: string): EarlierStep[] {
  const inside = (step: FlowStep): EarlierStep[] =>
    listsOf(step).flatMap(({ steps }) => steps.flatMap((inner) => [{ step: inner, isCertain: false }, ...inside(inner)]));
  const target = findStep(document, id);
  // The steps it is inside of are still going on, and their other branches are not taken
  return [...(target?.within ?? []), ...(target ? [target] : [])].flatMap(({ place }) =>
    (stepsAt(document, place.list) ?? []).slice(0, place.index).flatMap((step) => [{ step, isCertain: true }, ...inside(step)]),
  );
}

/** A flow as one begins, which nothing starts yet */
export const newFlow = (): FlowDocument => ({ label: 'New flow', triggers: [{ id: 'start', on: { event: '' }, steps: [] }] });

/** Whether what a trigger's steps do depends on what the event carries, so that trying them takes one. A flow they run is handed it */
export const readsEvent = ({ steps }: Pick<FlowTrigger, 'steps'>): boolean => /\bevent\b|"run-flow"/.test(JSON.stringify(steps));

/** Every id a flow's triggers and steps have */
export const idsOf = (document: Triggers): Set<string> =>
  new Set([...document.triggers.map(({ id }) => id), ...stepsOf(document).map(({ step }) => step.id)]);

/** An id nothing in the flow has, made of a few words: `Ask the agent` becomes `ask-the-agent`, or `ask-the-agent-2` */
export function newId(taken: ReadonlySet<string>, words: string): string {
  const slug = words
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-|-$/g, '');
  const base = slug || 'step';
  let id = base;
  for (let next = 2; taken.has(id); next++) id = `${base}-${next}`;
  return id;
}
