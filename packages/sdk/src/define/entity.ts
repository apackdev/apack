// Entities: the rows a pack stores, said once. From one declaration come the row's TypeScript type, what the database
// holds a write to, and what a new row starts with.
import type { RelationRules, RowRules } from '../ears/row-rules.ts';
import type { BaseEntity } from '../ears/types.ts';
import type { EmbeddingModelId } from '../services/models.ts';
import type { DefaultedKeys, Field, Fields, Held, May, Must, OptionalKeys, Simplify } from './fields.ts';

/** How an entity's rows are found, and numbered. `K` is the names of its fields */
export interface EntityOptions<K extends string = string, P extends string | undefined = string | undefined> {
  /**
   * Fields that `where` finds rows by without reading every row of the type; any field can be asked for. Several that
   * are asked for together are one entry, in the order from the one compared with a value to the one ordered by:
   * `['label', ['folder', 'position']]`. A list is looked up by `{ contains }`, when it is of text or ids
   */
  indexed?: readonly (K | Stamp | readonly (K | Stamp)[])[];
  /** What `query.of(type).search(text)` reads, most relevant first: fields that count alike, or each with its weight, a whole number */
  search?: readonly K[] | Readonly<Partial<Record<K, number>>>;
  /** What `where(field, { contains })` and `{ regex }` find letter by letter: ids, paths, messages, code */
  substrings?: readonly K[];
  /** What `near`, `like` and `hybrid` rank rows by: the meaning of these fields' text */
  embed?: {
    readonly from: readonly K[];
    /** How the text is split, each part on its own: whole (the default), at blank lines or at Markdown headings */
    readonly chunk?: 'whole' | 'paragraph' | 'heading';
    /** `provider:model`, run with the user's key for that provider */
    readonly model: EmbeddingModelId;
    /** How many numbers the model answers with */
    readonly dims: number;
  };
  /** Numbers each row `<prefix>-<n>`, in its `shortCode`: three capital letters no other entity of the app has */
  shortCode?: P;
}

/** The times every row has, which rows are ordered by as by a field of their own */
type Stamp = 'createdAt' | 'updatedAt';

/** An entity type, before it has a name: the key a feature lists it under names it */
export interface Entity<F extends Fields = Fields, P extends string | undefined = string | undefined> {
  readonly fields: F;
  readonly shortCode: P;
  /** What the database holds its rows to */
  readonly rules: RowRules;
}

/**
 * What a row of one type is.
 *
 * ```ts
 * // src/features/prompts/entities.ts
 * export const Prompt = entity({
 *   label: text(),
 *   category: text({ default: 'General' }),
 *   outputSchema: optional(json<object>()),
 * }, { indexed: ['label'], search: ['label'], shortCode: 'PRM' });
 * export type Prompt = RowOf<typeof Prompt>;
 * ```
 *
 * List it in the feature that owns it, `entities: { Prompt }`, and export it under the same name: `#generated/ears`
 * then knows `create('Prompt', …)` and what each field takes. Every row also has `id`, `entityType`, `createdAt` and
 * `updatedAt`, which the data writes itself.
 */
export function entity<F extends Fields, const P extends string | undefined = undefined>(
  fields: F,
  options: EntityOptions<NoInfer<keyof F & string>, P> = {},
): Entity<F, P> {
  const { indexed, search, substrings, embed, shortCode } = options;
  return {
    fields,
    shortCode: shortCode as P,
    rules: {
      fields: Object.fromEntries(Object.entries(fields).map(([name, { rule }]) => [name, rule])),
      ...(shortCode !== undefined && { shortCode }),
      ...(indexed?.length && { indexes: indexed }),
      ...(search && { search: searchWeights(search) }),
      ...(embed && { embed }),
      ...(substrings?.length && { substrings }),
    },
  };
}

function searchWeights(search: readonly string[] | Readonly<Partial<Record<string, number>>>): Readonly<Record<string, number>> {
  return Array.isArray(search) ? Object.fromEntries(search.map((name: string) => [name, 1])) : (search as Record<string, number>);
}

/** A relation kind, before it has a name */
export interface Relation<Weighted extends boolean = boolean> extends RelationRules {
  readonly weighted: Weighted;
}

/**
 * One kind of link between two entities, named by the key it is listed under:
 *
 * ```ts
 * export const relations = { has: relation(), contains: relation({ acyclic: true }) };
 * ```
 *
 * A kind joins two entities once each way. `acyclic` refuses a link that would close a circle, as in a tree of folders.
 * A `weighted` link carries a number.
 */
export function relation<const Weighted extends boolean = false>(
  rules: { acyclic?: boolean; weighted?: Weighted } = {},
): Relation<Weighted> {
  const { acyclic, weighted } = rules;
  return { ...(acyclic && { acyclic }), weighted: (weighted ?? false) as Weighted };
}

// ── What an entity's rows are, as types ──────────────────────────────────────

export type FieldsOf<E> = E extends Entity<infer F, string | undefined> ? F : never;
type Numbered<E> = E extends Entity<Fields, infer P> ? ([P] extends [string] ? { shortCode: `${P}-${number}` } : {}) : {};

/** A stored row: `export type Prompt = RowOf<typeof Prompt>` */
export type RowOf<E> = Simplify<BaseEntity & Held<FieldsOf<E>> & Numbered<E>>;

/** What creating one takes: a field with a default, or one that may be absent, can be left out */
export type NewOf<E, F = FieldsOf<E>> = Simplify<
  Must<F, Exclude<keyof F, OptionalKeys<F> | DefaultedKeys<F>>> & May<F, OptionalKeys<F> | DefaultedKeys<F>>
>;

/** What changing one takes: any of its fields, and `null` to clear one that may be absent */
export type ChangesOf<E, F = FieldsOf<E>> = {
  -readonly [K in keyof F]?: F[K] extends Field<infer T, infer Optional, boolean> ? (Optional extends true ? T | null : T) : never;
};
