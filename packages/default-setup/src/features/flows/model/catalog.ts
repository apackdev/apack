// What there is to build a flow from, as the editor is handed it: what the packs offer and what the user made. The words a
// flow is shown with come from here too, since a step only holds ids.
import type { FlowStep, FlowTrigger, PackStep, ParamSchema, ParamsSchema } from '@apackdev/sdk/define';
import type { ModelId } from '@apackdev/sdk/utils/pure';
import type { FlowRunNode } from '@apackdev/sdk/services';
import { NO_PARAMS } from '#features/scripts/model/params.ts';
import { scheduleInWords, type ScheduledEvent } from './schedule.ts';

export interface CatalogEvent {
  name: string;
  label: string;
  description?: string;
  /** What it carries, which a flow reads as `$.event` */
  payload: ParamSchema;
}

export interface CatalogScript {
  id: string;
  label: string;
  description?: string;
  category: string;
  params: ParamsSchema;
  output?: ParamSchema;
}

/** A kind of step that a pack adds */
export interface CatalogStep {
  type: PackStep['type'];
  label: string;
  description?: string;
  /** By its Lucide name */
  icon: string;
  params: ParamsSchema;
  output?: ParamSchema;
}

export interface CatalogFlow {
  id: string;
  label: string;
  description?: string;
  triggers: Array<Pick<FlowTrigger, 'id' | 'on'>>;
}

export interface FlowCatalog {
  events: CatalogEvent[];
  actions: CatalogScript[];
  prompts: CatalogScript[];
  steps: CatalogStep[];
  flows: CatalogFlow[];
}

/** What a model step asks when it names none */
export const DEFAULT_MODEL: ModelId = 'anthropic:claude-opus-5';

/** The event of a flow that nothing starts but a person, or another flow */
export const BY_HAND = 'flow.run';

/** The event of a run that a schedule started */
export const SCHEDULED = 'schedule';

export const isPackStep = (step: FlowStep): step is PackStep => step.type.includes('/');

export const eventOf = (catalog: FlowCatalog, on: FlowTrigger['on']): CatalogEvent | undefined =>
  'event' in on ? catalog.events.find(({ name }) => name === on.event) : undefined;

const SCHEDULE_PAYLOAD: ParamSchema = {
  type: 'object',
  properties: {
    date: { type: 'string', title: 'Date', description: 'The day it runs, such as 2026-12-23' },
    time: { type: 'string', title: 'Time', description: 'The time it runs, such as 09:00' },
    at: { type: 'number', title: 'Timestamp', description: 'In milliseconds since 1970, for code' },
  } satisfies Record<keyof ScheduledEvent, ParamSchema>,
  required: ['date', 'time', 'at'],
  additionalProperties: false,
};

/** What a flow that starts this way reads as `$.event`. `{}` is anything, as for an event that no pack declares */
export const payloadOf = (catalog: FlowCatalog, on: FlowTrigger['on']): ParamSchema =>
  'schedule' in on ? SCHEDULE_PAYLOAD : (eventOf(catalog, on)?.payload ?? {});

/** The script a step runs, or the pack's own step: what its params are of. A step that has none, or names one that is gone, has none */
export function scriptOf(catalog: FlowCatalog, step: FlowStep): CatalogScript | CatalogStep | undefined {
  if (step.type === 'action') return catalog.actions.find(({ id }) => id === step.action);
  if (step.type === 'model') return catalog.prompts.find(({ id }) => id === step.prompt);
  return isPackStep(step) ? catalog.steps.find(({ type }) => type === step.type) : undefined;
}

export const paramsTakenBy = (catalog: FlowCatalog, step: FlowStep): ParamsSchema => scriptOf(catalog, step)?.params ?? NO_PARAMS;

/** What starts a flow, in words: `Every weekday at 9:00 AM`, or an event by its name in the app */
export function triggerInWords(catalog: FlowCatalog, on: FlowTrigger['on']): string {
  if ('schedule' in on) return scheduleInWords(on.schedule);
  if (on.event === '') return 'Trigger not set';
  return eventOf(catalog, on)?.label ?? on.event;
}

/** What started a run, in words */
export function startInWords(catalog: FlowCatalog, { event, parentId }: Pick<FlowRunNode, 'event' | 'parentId'>): string {
  if (parentId !== undefined) return 'Run by another flow';
  if (!event) return '';
  if (event.isByHand) return 'Run manually';
  return event.name === SCHEDULED ? 'Run on schedule' : triggerInWords(catalog, { event: event.name });
}

/** What a step is called: by its user, or else after what it does */
export function stepInWords(catalog: FlowCatalog, step: FlowStep): string {
  if (step.label) return step.label;
  const script = scriptOf(catalog, step)?.label;
  switch (step.type) {
    case 'action':
      return script ?? (step.code === undefined ? 'Action not set' : 'Run code');
    case 'model':
      return script ?? 'Ask a model';
    case 'branch':
      return 'Choose a branch';
    case 'run-flow': {
      const flow = catalog.flows.find(({ id }) => id === step.flow)?.label;
      return flow ? `Run ${flow}` : 'Run a flow';
    }
    default:
      return script ?? step.type;
  }
}
