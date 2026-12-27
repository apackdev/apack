// What a pack's definitions say of its rows and its links, and the elmdb schema that holds the data to it. The rules are
// plain data, since a manifest has them: a tool that opens the data without running a pack reads them there.
import type { FieldDefinition, IndexDefinition, RelationDefinition, Schema, TypeDefinition } from '@elmdb/ears';
import type { EmbeddingModelId } from '../services/models.ts';

/** What one value is */
export type FieldType =
  | { readonly type: 'string' | 'number' | 'boolean' | 'any' }
  | { readonly type: 'enum'; readonly values: readonly string[] }
  /** The id of an entity of one of these types, or of any when none is named */
  | { readonly type: 'ref'; readonly to: readonly string[] }
  | { readonly type: 'list'; readonly of: FieldType };

/** What a field holds, and whether it may be absent or `null` */
export type FieldRule = FieldType & { readonly optional?: boolean; readonly nullable?: boolean };

/** What `near`, `like` and `hybrid` rank an entity's rows by */
export interface EmbedRule {
  /** The fields whose text it is */
  readonly from: readonly string[];
  /** How the text is split, each part on its own: whole (the default), at blank lines or at Markdown headings */
  readonly chunk?: 'whole' | 'paragraph' | 'heading';
  /** `provider:model`, run with the user's key for that provider */
  readonly model: EmbeddingModelId;
  /** How many numbers the model answers with */
  readonly dims: number;
}

/** What an entity's rows are held to, and what they are found by */
export interface RowRules {
  /** What each field holds. An entity that says nothing of them takes any field, and is found by those of `indexes` alone */
  readonly fields?: Readonly<Record<string, FieldRule>>;
  /** The prefix its rows are numbered with */
  readonly shortCode?: string;
  /** What `where` looks up: a field, or several together, in the order they are asked for */
  readonly indexes?: readonly (string | readonly string[])[];
  /** What `search` reads: how much each field counts, from 1 */
  readonly search?: Readonly<Record<string, number>>;
  /** What `where(field, { contains })` and `{ regex }` look up */
  readonly substrings?: readonly string[];
  readonly embed?: EmbedRule;
}

/** What the links of a kind are held to */
export interface RelationRules {
  /** Refuses a link that would close a circle */
  readonly acyclic?: boolean;
  /** Whether a link carries a weight */
  readonly weighted?: boolean;
}

/** What the data is made of: every entity and every kind of link there may be, each with its rules */
export interface DataRules {
  readonly entities: Readonly<Record<string, RowRules>>;
  readonly relations: Readonly<Record<string, RelationRules>>;
}

/** The names of the indexes an entity has beside those of its `indexes`, which are named by their fields */
export const SEARCH_INDEX = 'text:search';
const SUBSTRINGS_INDEX = 'text:substrings';
/** One of its own for each model, since what two models answer can't be compared */
export const embedIndex = ({ model }: EmbedRule) => `vector:${model}`;

/** Holds what a row's text was embedded by (`embeddedBy`), and nothing while it waits for that. No row that is read has it */
export const EMBEDDED_BY = 'embeddedBy';

/** What the content of a pack finds a row it wrote by, and what it wrote into it. Any entity's row may have them */
const CONTENT_KEY = 'contentKey';
const CONTENT_HASH = 'contentHash';

const absent = <F extends FieldDefinition>(field: F) => ({ ...field, optional: true });
/**
 * A field of a pack's. The database holds what kind of value it has, and lets it be absent or `null`: rows may be older than
 * the field, and a database that refused them would refuse the pack. Whether a row may do without it is asked as the row is
 * written (`create-ears.ts`)
 */
const held = (field: FieldType) => ({ ...typeOf(field), optional: true, nullable: true });

/** What the data writes itself, on every row */
const STAMPS: Readonly<Record<string, FieldDefinition>> = {
  createdAt: { type: 'number' },
  updatedAt: absent({ type: 'number' }),
  trashedAt: absent({ type: 'number' }),
  [CONTENT_KEY]: absent({ type: 'string' }),
  [CONTENT_HASH]: absent({ type: 'string' }),
};

function typeOf(field: FieldType): FieldDefinition {
  switch (field.type) {
    case 'enum':
      return { type: 'enum', values: [...field.values] };
    // An id may name a row that is gone, or one of a pack that is: elmdb's own refs refuse both
    case 'ref':
      return { type: 'string' };
    case 'list':
      return { type: 'list', of: typeOf(field.of) } as FieldDefinition;
    default:
      return { type: field.type };
  }
}

/** Whether a field is a list of text, which elmdb looks in: ids are text to it */
export const isTextList = (rule: FieldType | undefined): boolean =>
  rule?.type === 'list' && (rule.of.type === 'string' || rule.of.type === 'ref');

function entityDefinition(type: string, rules: RowRules): TypeDefinition {
  const { fields, shortCode, indexes = [], search, substrings, embed } = rules;
  const all: Record<string, FieldDefinition> = {
    ...STAMPS,
    ...(shortCode !== undefined && { shortCode: absent({ type: 'string' }) }),
    ...(embed && { [EMBEDDED_BY]: absent({ type: 'string' }) }),
  };
  for (const [name, field] of Object.entries(fields ?? {})) {
    if (Object.hasOwn(all, name) || name === 'id' || name === 'entityType') {
      throw new Error(`The entity ${type} has a field "${name}": every row has that already, and the data writes it`);
    }
    all[name] = held(field);
  }

  const found: Record<string, IndexDefinition> = { [CONTENT_KEY]: { kind: 'value', fields: [CONTENT_KEY] } };
  const named = (names: readonly string[]) => {
    for (const name of names) {
      if (Object.hasOwn(all, name)) continue;
      if (fields) throw new Error(`The entity ${type} is found by "${name}", a field it doesn't have`);
      all[name] = held({ type: 'any' });
    }
    return [...names];
  };
  for (const index of indexes) {
    const names = typeof index === 'string' ? [index] : index;
    const lists = names.filter((name) => fields?.[name]?.type === 'list');
    if (lists.length > 0 && (names.length > 1 || !isTextList(fields?.[names[0]!]))) {
      throw new Error(
        `The entity ${type} can't be indexed by ${names.join(' and ')}: a list is looked up only when it is of text or ids, alone`,
      );
    }
    found[names.join('+')] = { kind: lists.length > 0 ? 'trigram' : 'value', fields: named(names) };
  }
  if (shortCode !== undefined) found.shortCode = { kind: 'value', fields: ['shortCode'], unique: true };
  if (search) found[SEARCH_INDEX] = { kind: 'text', fields: named(Object.keys(search)).map((name) => [name, search[name]!]) };
  if (substrings?.length) found[SUBSTRINGS_INDEX] = { kind: 'trigram', fields: named(substrings) };
  if (embed) {
    found[embedIndex(embed)] = { kind: 'vector', fields: named(embed.from), dims: embed.dims };
    found[EMBEDDED_BY] = { kind: 'value', fields: [EMBEDDED_BY] };
  }
  return {
    fields: all,
    indexes: found,
    ...(!fields && { additionalFields: true }),
  };
}

/** @internal The schema of a database that is held to `rules` */
export function _engineSchema({ entities, relations }: DataRules): Schema {
  return {
    types: Object.fromEntries(Object.entries(entities).map(([type, rules]) => [type, entityDefinition(type, rules)])),
    relations: Object.fromEntries(
      Object.entries(relations).map(([kind, { acyclic, weighted }]): [string, RelationDefinition] => [
        kind,
        { ...(acyclic && { acyclic }), ...(weighted && { weighted }) },
      ]),
    ),
  };
}
