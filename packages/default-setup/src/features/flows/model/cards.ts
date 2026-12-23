// The cards a flow is drawn as, one for each trigger and each step: how the arrows go from one to the next, and what each says.
import type { FlowStep } from '@apackdev/sdk/define';
import { scriptOf, stepInWords, type FlowCatalog } from './catalog.ts';
import { branchName, elseName, findStep, isSameList, listsOf, stepsAt, type StepList, type StepPlace, type Triggers } from './document.ts';
import { inShort } from './values.ts';

export type Direction = 'up' | 'down' | 'left' | 'right';

/** The card an arrow goes to, along the steps as they are drawn: into the branches and out of them, and across from one to another */
export function cardBeside(document: Triggers, id: string, direction: Direction): string | undefined {
  const { triggers } = document;
  const at = triggers.findIndex((trigger) => trigger.id === id);
  if (at !== -1) {
    const above = triggers[at - 1];
    if (direction === 'down') return (triggers[at]!.steps[0] ?? triggers[at + 1])?.id;
    return direction === 'up' && above ? (lowestIn(above.steps) ?? above.id) : undefined;
  }
  const found = findStep(document, id);
  if (!found) return undefined;
  const { step, place, trigger, within } = found;
  switch (direction) {
    case 'up': {
      const before = stepsAt(document, place.list)![place.index - 1];
      return before ? lowestIn([before]) : (within.at(-1)?.step ?? trigger).id;
    }
    case 'down': {
      const inner = listsOf(step).find(({ steps }) => steps.length > 0)?.steps[0];
      if (inner) return inner.id;
      // What follows it, or else what follows the branches it is in
      const after = [found, ...within.toReversed()].map((around) => stepsAt(document, around.place.list)![around.place.index + 1]);
      return (after.find(Boolean) ?? triggers[triggers.indexOf(trigger) + 1])?.id;
    }
    default: {
      const lists = within.length > 0 ? listsOf(within.at(-1)!.step) : [];
      const own = lists.findIndex(({ list }) => isSameList(list, place.list));
      const beside = direction === 'left' ? lists.slice(0, Math.max(own, 0)).toReversed() : lists.slice(own + 1);
      // An empty branch has no card to go to
      const steps = beside.find((other) => other.steps.length > 0)?.steps ?? [];
      return steps[Math.min(place.index, steps.length - 1)]?.id;
    }
  }
}

/** The step that is drawn lowest: where the last one has branches, the end of the first with a step in it */
function lowestIn(steps: readonly FlowStep[]): string | undefined {
  const last = steps.at(-1);
  const inner = last && listsOf(last).find((own) => own.steps.length > 0);
  return inner ? lowestIn(inner.steps) : last?.id;
}

/** The card to go on from when one is deleted: what takes its place, or else what was before it */
export function cardLeftBy(document: Triggers, id: string): string | undefined {
  const found = findStep(document, id);
  const cards: ReadonlyArray<{ id: string }> = found ? stepsAt(document, found.place.list)! : document.triggers;
  const at = cards.findIndex((card) => card.id === id);
  return (cards[at + 1] ?? cards[at - 1] ?? found?.within.at(-1)?.step ?? found?.trigger)?.id;
}

/** The card a place is under: the step before it, or else what its list belongs to */
export const cardAbove = (document: Triggers, { list, index }: StepPlace): string | undefined =>
  stepsAt(document, list)?.[index - 1]?.id ?? ('trigger' in list ? list.trigger : list.step);

/** Where a card is among those it is one of, in words: `2 of 3 in Branch 1` */
export function placeInWords(document: Triggers, id: string): string {
  const found = findStep(document, id);
  const { list, index } = found?.place ?? { list: undefined, index: document.triggers.findIndex((trigger) => trigger.id === id) };
  const place = `${index + 1} of ${(list ? stepsAt(document, list)! : document.triggers).length}`;
  const holder = found?.within.at(-1)?.step;
  return holder ? `${place} in ${listName(holder, list!)}` : place;
}

/** What a list of steps is called on the step it is of: the name of the branch */
export function listName(step: FlowStep, list: StepList): string {
  if (step.type !== 'branch' || !('step' in list)) return '';
  return list.branch === 'else' ? elseName(step) : branchName(step.branches[list.branch] ?? {}, list.branch);
}

/** What a step does it with, for the line under what it is called: its values in short, after what it runs where its user gave it a name */
export function detailOf(catalog: FlowCatalog, step: FlowStep): string {
  const { label, ...unnamed } = step;
  return [...(label ? [stepInWords(catalog, unnamed as FlowStep)] : []), ...valuesOf(catalog, step).map(inShort)]
    .filter(Boolean)
    .join(' · ');
}

function valuesOf(catalog: FlowCatalog, step: FlowStep): unknown[] {
  if (step.type === 'branch' || step.type === 'run-flow') return [];
  if (step.type === 'model' && !step.prompt) return [step.text];
  if (step.type === 'action' && step.code !== undefined) return [step.code.split('\n').find((line) => line.trim())];
  const { params = {} } = step;
  const known = Object.keys(scriptOf(catalog, step)?.params.properties ?? {});
  // In the order the script takes them, whichever was filled in first
  return [...known, ...Object.keys(params).filter((name) => !known.includes(name))].map((name) => params[name]);
}
