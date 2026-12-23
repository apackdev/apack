// What is at each path a step could read, from what the event carries and what the steps before it answer.
import type { FlowDocument, FlowStep, ParamSchema } from '@apackdev/sdk/define';
import { labelOf } from '#features/scripts/model/params.ts';
import { typeOf } from '#features/scripts/model/type-of.ts';
import { payloadOf, scriptOf, stepInWords, triggerInWords, type FlowCatalog } from './catalog.ts';
import { findStep, stepsBefore, type EarlierStep } from './document.ts';
import { formatPath, type PathKeys } from './paths.ts';

const TEXT: ParamSchema = { type: 'string' };

/** What a model step answers */
export const modelResult = (output?: ParamSchema): ParamSchema => ({
  type: 'object',
  properties: { text: { ...TEXT, title: 'Text' }, ...(output && { output: { title: 'Answer', ...output } }) },
});

/** What is known of a step's result. `{}` is anything */
export function resultOf(catalog: FlowCatalog, step: FlowStep): ParamSchema {
  const output = scriptOf(catalog, step)?.output;
  if (step.type === 'model') return modelResult(output);
  if (step.type === 'branch') return { type: 'object', properties: { taken: { ...TEXT, title: 'Branch taken' } } };
  return output ?? {};
}

/** A path a step could read, with what to say of it */
export interface PathOption {
  path: string;
  /** What is there: `Title` */
  label: string;
  /** Where it comes from: the event, or a step by its name */
  from: string;
  /** What is known of the value. `{}` is anything */
  schema: ParamSchema;
  description?: string;
  /** The step it is from is in a branch, and may not have run */
  isUnsure?: true;
}

/** How deep in a value paths are offered. Anything below can still be typed */
const DEPTH = 4;

/** Everything a step could read, what happened first and then each step before it. For a flow's own, `id` is a trigger's */
export function pathsFor(document: FlowDocument, catalog: FlowCatalog, id: string): PathOption[] {
  const trigger = findStep(document, id)?.trigger ?? document.triggers.find((own) => own.id === id);
  if (!trigger) return [];
  const before = stepsBefore(document, id);
  const last = lastBefore(before);
  return [
    ...within(['event'], payloadOf(catalog, trigger.on), { label: 'What happened', from: triggerInWords(catalog, trigger.on) }),
    ...before.flatMap(({ step, isCertain }) =>
      within(['steps', step.id], resultOf(catalog, step), {
        label: 'Its result',
        from: stepInWords(catalog, step),
        ...(!isCertain && { isUnsure: true as const }),
      }),
    ),
    ...(last.steps.length > 0
      ? [
          {
            path: '$.last',
            label: 'The result before',
            from: last.steps.length === 1 ? stepInWords(catalog, last.steps[0]!) : 'Whichever step ran last',
            schema: last.steps.length === 1 ? resultOf(catalog, last.steps[0]!) : {},
            ...(!last.isCertain && { isUnsure: true as const }),
          },
        ]
      : []),
  ];
}

/** The steps `$.last` may be the result of: the one before, and after a branch any that it may have taken. Uncertain when there may be none */
function lastBefore(before: readonly EarlierStep[]): { steps: FlowStep[]; isCertain: boolean } {
  const steps = before.filter(({ step }) => step.type !== 'branch');
  const certain = steps.findLastIndex(({ isCertain }) => isCertain);
  return { steps: steps.slice(Math.max(certain, 0)).map(({ step }) => step), isCertain: certain !== -1 };
}

/** A value and what is in it */
function within(keys: PathKeys, schema: ParamSchema, about: Omit<PathOption, 'path' | 'schema'>, depth = 0): PathOption[] {
  const { description } = schema;
  const own: PathOption = { path: formatPath(keys), schema, ...about, ...(description && { description }) };
  if (depth >= DEPTH) return [own];
  const parts = Object.entries(schema.properties ?? {}).flatMap(([name, part]) =>
    within([...keys, name], part, { ...about, label: labelOf(name, part) }, depth + 1),
  );
  return [own, ...parts];
}

/** Whether a value of this shape may hold something there: only an object whose every field is known can't */
export function mayHold(schema: ParamSchema, [key, ...rest]: ReadonlyArray<string | number>): boolean {
  if (key === undefined) return true;
  if (schema.anyOf) return schema.anyOf.some((part) => mayHold(part, [key, ...rest]));
  const part = schema.properties?.[key];
  return part ? mayHold(part, rest) : !(schema.properties && schema.additionalProperties === false);
}

/** A value as one could be, which a flow is tried with before anything has happened */
export function sampleOf(schema: ParamSchema, name = 'value'): unknown {
  const [choice] = (schema.enum ?? []).filter((value) => value !== null);
  if (choice !== undefined) return choice;
  if (schema.anyOf) return sampleOf(schema.anyOf.find(({ type }) => type !== 'null') ?? {}, name);
  const [type] = [schema.type ?? []].flat().filter((each) => each !== 'null');
  switch (type) {
    case 'string':
      return labelOf(name, schema);
    case 'number':
    case 'integer':
      return schema.minimum ?? 1;
    case 'boolean':
      return true;
    case 'array':
      return schema.items ? [sampleOf(schema.items, name)] : [];
    case 'object':
      return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([key, part]) => [key, sampleOf(part, key)]));
    default:
      return null;
  }
}

// ── For the code written in a step ───────────────────────────────────────────

/** What a step's own code, or a condition's, reads: the types of `event`, `steps`, `last` and `flow` */
export function dataTypes(document: FlowDocument, catalog: FlowCatalog, id: string): Record<'event' | 'steps' | 'last' | 'flow', string> {
  const trigger = findStep(document, id)?.trigger;
  const before = stepsBefore(document, id);
  const last = lastBefore(before);
  const lastTypes = [...last.steps.map((step) => typeOf(resultOf(catalog, step))), ...(last.isCertain ? [] : ['undefined'])];
  const steps = before.map(
    ({ step, isCertain }) => `${JSON.stringify(step.id)}${isCertain ? '' : '?'}: ${typeOf(resultOf(catalog, step))}`,
  );
  return {
    event: typeOf(trigger ? payloadOf(catalog, trigger.on) : {}),
    steps: `{ ${steps.join('; ')} }`,
    last: [...new Set(lastTypes)].join(' | '),
    flow: '{ id: string; label: string }',
  };
}
