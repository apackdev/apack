// What the editor does to a flow, each a function from one document to the next. A document is never changed in place, so
// undoing an edit is showing the document before it, and a step that wasn't touched is the same object in both.
import type { ActionStep, BranchStep, FlowBranch, FlowDocument, FlowStep, FlowTrigger } from '@apackdev/sdk/define';
import type { Direction } from './cards.ts';
import { findStep, idsOf, isSameList, listsOf, newId, stepsAt, type StepList, type StepPlace } from './document.ts';
import { formatPath, parsePath } from './paths.ts';
import { mapPaths } from './values.ts';

/** A step as it is added: the flow gives it its id, made of `name` */
export type NewStep = { [S in FlowStep as S['type']]: Omit<S, 'id'> }[FlowStep['type']];

/** What may be changed of a step, of whichever type it is */
export type StepChanges = { [S in FlowStep as S['type']]: Partial<Omit<S, 'id' | 'type'>> }[FlowStep['type']];

/** An edit that made something, with the id it was given */
export interface Made {
  document: FlowDocument;
  id: string;
}

// ── Steps ────────────────────────────────────────────────────────────────────

export function addStep(document: FlowDocument, place: StepPlace, step: NewStep, name: string): Made {
  const id = newId(idsOf(document), name);
  return { document: insert(document, place, { ...step, id } as FlowStep), id };
}

export const removeStep = (document: FlowDocument, id: string): FlowDocument => {
  const found = findStep(document, id);
  return found ? changeList(document, found.place.list, (steps) => steps.filter((step) => step.id !== id)) : document;
};

/** Puts a step elsewhere, with what is in its branches. Not into itself, nor where it is: then the document stays as it is */
export function moveStep(document: FlowDocument, id: string, place: StepPlace): FlowDocument {
  const found = findStep(document, id);
  if (!found || isInside(found.step, place.list) || !stepsAt(document, place.list)) return document;
  // Taking it out moves up what comes after it in its own list
  const past = isSameList(found.place.list, place.list) ? place.index - found.place.index : undefined;
  if (past === 0 || past === 1) return document;
  return insert(removeStep(document, id), { ...place, index: place.index - (past !== undefined && past > 1 ? 1 : 0) }, found.step);
}

const isInside = (step: FlowStep, list: StepList): boolean =>
  listsOf(step).some((own) => isSameList(own.list, list) || own.steps.some((inner) => isInside(inner, list)));

/** Where a key takes a step: past its neighbour, into the branches it meets on the way, and out of them at either end */
export function placeBeside(document: FlowDocument, id: string, direction: 'up' | 'down'): StepPlace | undefined {
  const found = findStep(document, id);
  if (!found) return undefined;
  const { list, index } = found.place;
  const neighbour = stepsAt(document, list)?.[direction === 'up' ? index - 1 : index + 1];
  if (!neighbour) {
    const around = found.within.at(-1)?.place;
    return around && { list: around.list, index: direction === 'up' ? around.index : around.index + 1 };
  }
  const inner = listsOf(neighbour);
  if (inner.length === 0) return { list, index: direction === 'up' ? index - 1 : index + 2 };
  return direction === 'up' ? { list: inner.at(-1)!.list, index: inner.at(-1)!.steps.length } : { list: inner[0]!.list, index: 0 };
}

/** Where a key takes a step that is in a branch: the same height in the branch beside it, or its end when that is shorter */
export function placeInBranchBeside(document: FlowDocument, id: string, direction: 'left' | 'right'): StepPlace | undefined {
  const found = findStep(document, id);
  const holder = found?.within.at(-1);
  if (!found || !holder) return undefined;
  const lists = listsOf(holder.step);
  const at = lists.findIndex(({ list }) => isSameList(list, found.place.list));
  const beside = lists[at + (direction === 'left' ? -1 : 1)];
  return beside && { list: beside.list, index: Math.min(found.place.index, beside.steps.length) };
}

/** Changes what a step says. A key given as `undefined` is taken off it */
export const patchStep = (document: FlowDocument, id: string, changes: StepChanges): FlowDocument =>
  changeStep(document, id, (step) => said({ ...step, ...changes }) as unknown as FlowStep);

/** What a step hands to a script, with one of the values another, or taken out with `undefined` */
export function patchParam(document: FlowDocument, id: string, of: 'params' | 'fallbacks', name: string, value: unknown): FlowDocument {
  const held = findStep(document, id)?.step;
  const params = said({ ...(held && of in held ? (held as ActionStep)[of] : {}), [name]: value });
  return patchStep(document, id, { [of]: Object.keys(params).length > 0 ? params : undefined });
}

/** A copy of a step after it, with what is in its branches. What reads a step in the copy reads the copy's */
export function duplicateStep(document: FlowDocument, id: string): Made | undefined {
  const found = findStep(document, id);
  if (!found) return undefined;
  const { copy, ids } = copySteps([found.step], idsOf(document));
  const { list, index } = found.place;
  return { document: insert(document, { list, index: index + 1 }, copy[0]!), id: ids.get(id)! };
}

// ── Branches ─────────────────────────────────────────────────────────────────

export const addBranch = (document: FlowDocument, id: string, branch: FlowBranch): FlowDocument =>
  changeBranches(document, id, (branches) => [...branches, branch]);

export const patchBranch = (document: FlowDocument, id: string, at: number, changes: Partial<FlowBranch>): FlowDocument =>
  changeBranches(document, id, (branches) =>
    branches.map((branch, index) => (index === at ? (said({ ...branch, ...changes }) as unknown as FlowBranch) : branch)),
  );

export const removeBranch = (document: FlowDocument, id: string, at: number): FlowDocument =>
  changeBranches(document, id, (branches) => branches.filter((_, index) => index !== at));

/** Has a branch tried earlier or later: the first that holds is the one taken */
export const moveBranch = (document: FlowDocument, id: string, from: number, to: number): FlowDocument =>
  changeBranches(document, id, (branches) => moved(branches, from, to));

const changeBranches = (document: FlowDocument, id: string, change: (branches: FlowBranch[]) => FlowBranch[]): FlowDocument =>
  changeStep(document, id, (step) => (step.type === 'branch' ? { ...step, branches: change(step.branches) } : step));

// ── Triggers ─────────────────────────────────────────────────────────────────

export function addTrigger(document: FlowDocument, trigger: Omit<FlowTrigger, 'id'>, name: string): Made {
  const id = newId(idsOf(document), name);
  return { document: { ...document, triggers: [...document.triggers, { id, ...trigger }] }, id };
}

export const patchTrigger = (document: FlowDocument, id: string, changes: Partial<Omit<FlowTrigger, 'id' | 'steps'>>): FlowDocument => ({
  ...document,
  triggers: document.triggers.map((trigger) =>
    trigger.id === id ? (said({ ...trigger, ...changes }) as unknown as FlowTrigger) : trigger,
  ),
});

export const removeTrigger = (document: FlowDocument, id: string): FlowDocument => ({
  ...document,
  triggers: document.triggers.filter((trigger) => trigger.id !== id),
});

export function duplicateTrigger(document: FlowDocument, id: string): Made | undefined {
  const at = document.triggers.findIndex((trigger) => trigger.id === id);
  const trigger = document.triggers[at];
  if (!trigger) return undefined;
  const taken = idsOf(document);
  const copyId = newId(taken, id);
  const { copy: steps } = copySteps(trigger.steps, new Set([...taken, copyId]));
  return { document: { ...document, triggers: document.triggers.toSpliced(at + 1, 0, { ...trigger, id: copyId, steps }) }, id: copyId };
}

/** Another place among the triggers. The first is the one another flow runs when it names none */
export const moveTrigger = (document: FlowDocument, id: string, to: number): FlowDocument => ({
  ...document,
  triggers: moved(
    document.triggers,
    document.triggers.findIndex((trigger) => trigger.id === id),
    to,
  ),
});

// ── A card, whether it is a trigger or a step ────────────────────────────────

/** Moves it where an arrow points, or answers nothing where there is no place that way */
export function moveCard(document: FlowDocument, id: string, direction: Direction): FlowDocument | undefined {
  const isAcross = direction === 'left' || direction === 'right';
  const at = document.triggers.findIndex((trigger) => trigger.id === id);
  if (at !== -1) {
    const to = at + (direction === 'up' ? -1 : 1);
    return isAcross || !document.triggers[to] ? undefined : moveTrigger(document, id, to);
  }
  const place = isAcross ? placeInBranchBeside(document, id, direction) : placeBeside(document, id, direction);
  return place && moveStep(document, id, place);
}

export const removeCard = (document: FlowDocument, id: string): FlowDocument =>
  findStep(document, id) ? removeStep(document, id) : removeTrigger(document, id);

export const duplicateCard = (document: FlowDocument, id: string): Made | undefined =>
  duplicateStep(document, id) ?? duplicateTrigger(document, id);

// ── What they are made of ────────────────────────────────────────────────────

function moved<T>(items: T[], from: number, to: number): T[] {
  const item = items[from];
  return item === undefined || to < 0 || to >= items.length ? items : items.toSpliced(from, 1).toSpliced(to, 0, item);
}

const insert = (document: FlowDocument, { list, index }: StepPlace, step: FlowStep): FlowDocument =>
  changeList(document, list, (steps) => steps.toSpliced(index, 0, step));

function changeList(document: FlowDocument, list: StepList, change: (steps: FlowStep[]) => FlowStep[]): FlowDocument {
  if ('step' in list) return changeStep(document, list.step, (step) => (step.type === 'branch' ? changeOwnList(step, list, change) : step));
  const triggers = document.triggers.map((trigger) =>
    trigger.id === list.trigger ? { ...trigger, steps: change(trigger.steps) } : trigger,
  );
  return { ...document, triggers };
}

const changeOwnList = (
  step: BranchStep,
  { branch }: Extract<StepList, { step: string }>,
  change: (steps: FlowStep[]) => FlowStep[],
): BranchStep =>
  branch === 'else'
    ? { ...step, else: change(step.else ?? []) }
    : { ...step, branches: step.branches.map((own, index) => (index === branch ? { ...own, steps: change(own.steps) } : own)) };

function changeStep(document: FlowDocument, id: string, change: (step: FlowStep) => FlowStep): FlowDocument {
  const place = findStep(document, id)?.place;
  return place ? changeList(document, place.list, (steps) => steps.map((step) => (step.id === id ? change(step) : step))) : document;
}

const said = (fields: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

/** Steps again under ids of their own, each path among them to one of them leading to its copy */
function copySteps(steps: FlowStep[], taken: ReadonlySet<string>): { copy: FlowStep[]; ids: ReadonlyMap<string, string> } {
  const ids = new Map<string, string>();
  const used = new Set(taken);
  const name = (step: FlowStep): void => {
    const id = newId(used, step.id.replace(/-\d+$/, ''));
    used.add(id);
    ids.set(step.id, id);
    for (const inner of listsOf(step)) inner.steps.forEach(name);
  };
  steps.forEach(name);
  const again = (step: FlowStep): FlowStep => {
    const { id, ...rest } = step;
    if (rest.type !== 'branch') return { id: ids.get(id)!, ...(readFrom(rest, ids) as Omit<FlowStep, 'id'>) } as FlowStep;
    const { branches, else: otherwise, ...branch } = rest;
    return {
      id: ids.get(id)!,
      ...branch,
      branches: branches.map((own) => ({ ...own, when: readFrom(own.when, ids) as FlowBranch['when'], steps: own.steps.map(again) })),
      ...(otherwise && { else: otherwise.map(again) }),
    };
  };
  return { copy: steps.map(again), ids };
}

/** A value whose paths to `$.steps.<id>` lead to the id each step has now */
const readFrom = (value: unknown, ids: ReadonlyMap<string, string>): unknown =>
  mapPaths(value, (path) => {
    const [root, step, ...rest] = parsePath(path) ?? [];
    const id = root === 'steps' ? ids.get(String(step)) : undefined;
    return id === undefined ? path : formatPath(['steps', id, ...rest]);
  });
