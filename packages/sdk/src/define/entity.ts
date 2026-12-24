// Entities: the rows a pack stores, said once. From one declaration come the row's TypeScript type, what the database
// holds a write to, and what a new row starts with.
import type { BaseEntity, RelationRules, RowRules, SearchDeclaration } from '@elmdb/ears';
import type { EmbeddingModelId } from '../services/models.ts';
import type { DefaultedKeys, Field, Fields, Held, May, Must, OptionalKeys, Simplify } from './fields.ts';

/** A language the database knows the stems of, by its ISO 639-1 code */
type StemLanguage =
  | 'ar'
  | 'da'
  | 'de'
  | 'el'
  | 'en'
  | 'es'
  | 'fi'
  | 'fr'
  | 'hu'
  | 'it'
  | 'nl'
  | 'no'
  | 'pt'
  | 'ro'
  | 'ru'
  | 'sv'
  | 'ta'
  | 'tr';

/** How an entity's rows are found, and numbered. `K` is the names of its fields */
export interface EntityOptions<K extends string = string, P extends string | undefined = string | undefined> {
  /** Fields that `where(field, value)` finds rows by without reading every row of the type. Any field can be asked for */
  indexed?: readonly K[];
  /** What `query(type).search(text)` reads, most relevant first: fields that count alike, or each with its weight */
  search?: readonly K[] | Readonly<Partial<Record<K, number>>>;
  /** The language `search` also finds a word's other forms in: with `en`, "running" finds "runs" */
  stem?: StemLanguage;
  /** What `containing(text)` and `matching(pattern)` read, letter by letter: ids, paths, messages, code */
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
  /** Kept in the order they last changed. A projection made `from` this entity needs it; a write costs a fifth more */
  changeOrder?: boolean;
  /** Numbers each row `<prefix>-<n>`, in its `shortCode`: three capital letters no other entity of the app has */
  shortCode?: P;
}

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
 * `updatedAt`, which are the engine's to write.
 */
export function entity<F extends Fields, const P extends string | undefined = undefined>(
  fields: F,
  options: EntityOptions<NoInfer<keyof F & string>, P> = {},
): Entity<F, P> {
  const { indexed, search, stem, substrings, embed, changeOrder, shortCode } = options;
  const names = Object.keys(fields);
  return {
    fields,
    shortCode: shortCode as P,
    rules: {
      required: names.filter((name) => !fields[name]!.optional).toSorted(),
      ...(shortCode !== undefined && { shortCode }),
      ...(indexed?.length && { indexes: indexed }),
      ...(search && { search: { fields: searchWeights(search), ...(stem && { stem }) } }),
      ...(embed && { embed }),
      ...(substrings?.length && { substrings }),
      ...(changeOrder && { changeOrder }),
      ...(names.length > 0 && { fields: Object.fromEntries(names.map((name) => [name, fields[name]!.rule])) }),
    },
  };
}

function searchWeights(search: readonly string[] | Readonly<Partial<Record<string, number>>>): SearchDeclaration['fields'] {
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
 * `acyclic` refuses a link that would close a circle, as in a tree of folders. Two entities are joined once by a kind,
 * or once for each value of the `key` fields of the link's info. A `weighted` link carries a number that ranks read.
 */
export function relation<const Weighted extends boolean = false>(
  rules: { acyclic?: boolean; key?: readonly string[]; weighted?: Weighted } = {},
): Relation<Weighted> {
  const { acyclic, key, weighted } = rules;
  return { ...(acyclic && { acyclic }), ...(key?.length && { key }), weighted: (weighted ?? false) as Weighted };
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
