// What is at each path a step could read, from what the event carries and what the steps before it answer.
import type { FlowDocument, FlowStep, ParamSchema } from '@apackdev/sdk/define';
import { isPlainObject } from '@apackdev/sdk/utils/pure';
import { labelOf } from '#features/scripts/model/params.ts';
import { typeOf } from '#features/scripts/model/type-of.ts';
import { payloadOf, scriptOf, stepInWords, triggerInWords, type FlowCatalog } from './catalog.ts';
import { findStep, stepsBefore, type EarlierStep } from './document.ts';
import { formatPath, type PathKeys } from './paths.ts';

/**
 * What is known of a step's result. `{}` is anything. Where nobody says what it is, what the step was seen to answer
 * shows it.
 */
export function resultOf(catalog: FlowCatalog, step: FlowStep, answered?: unknown): ParamSchema {
  const result = whenItWorks(step, scriptOf(catalog, step)?.output) ?? shapeOf(answered);
  if (step.onError !== 'continue') return result;
  // The flow goes on after it failed, with why in the place of its result
  const properties = { ...result.properties, error: { type: 'string', title: 'What went wrong' } };
  return { ...result, type: 'object', properties, required: [] };
}

function whenItWorks(step: FlowStep, output: ParamSchema | undefined): ParamSchema | undefined {
  const holding = (properties: Record<string, ParamSchema>): ParamSchema => ({
    type: 'object',
    properties,
    required: Object.keys(properties),
  });
  if (step.type === 'branch')
    return { ...holding({ taken: { type: ['string', 'null'], title: 'Branch taken' } }), additionalProperties: false };
  if (step.type !== 'model') return output;
  // It holds how long the answer was and why it ended too, which few steps read
  return holding({ text: { type: 'string', title: 'Text' }, ...(output && { output: { title: 'Answer', ...output } }) });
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

/**
 * Everything a step could read, what happened first and then each step before it. For a flow's own, `id` is a trigger's.
 * `answered` is what a step was seen to answer, which shows the shape of a result that nobody says the shape of.
 */
export function pathsFor(
  document: FlowDocument,
  catalog: FlowCatalog,
  id: string,
  answered: (step: string) => unknown = () => undefined,
): PathOption[] {
  const trigger = findStep(document, id)?.trigger ?? document.triggers.find((own) => own.id === id);
  if (!trigger) return [];
  const before = stepsBefore(document, id);
  const last = lastBefore(before);
  const resultIn = (step: FlowStep) => resultOf(catalog, step, answered(step.id));
  return [
    ...within(['event'], payloadOf(catalog, trigger.on), { label: 'What happened', from: triggerInWords(catalog, trigger.on) }),
    ...before.flatMap(({ step, isCertain }) =>
      within(['steps', step.id], resultIn(step), {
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
            from: 'The step before',
            description: last.steps.length === 1 ? stepInWords(catalog, last.steps[0]!) : 'Whichever ran last',
            schema: last.steps.length === 1 ? resultIn(last.steps[0]!) : {},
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

/** The option a path is, or for one that goes on from where the options end, what is known of it by the nearest */
export function findPath(paths: readonly PathOption[], path: string): PathOption | undefined {
  const known = paths.findLast((own) => path === own.path || path.startsWith(`${own.path}.`) || path.startsWith(`${own.path}[`));
  if (!known || known.path === path) return known;
  const { from, isUnsure } = known;
  return { path, label: path.slice(known.path.length).replace(/^\./, ''), from, schema: {}, ...(isUnsure && { isUnsure }) };
}

/** The shape that one value shows */
export function shapeOf(value: unknown): ParamSchema {
  if (Array.isArray(value)) return { type: 'array', items: shapeOf(value[0]) };
  if (isPlainObject(value)) {
    return { type: 'object', properties: Object.fromEntries(Object.entries(value).map(([name, part]) => [name, shapeOf(part)])) };
  }
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? { type: typeof value } : {};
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
