// The shape of a built pack's manifest: the SDK's `PackManifest`, part for part, and nothing beside it. `apack pack build`
// writes one from the pack's definition, so what is refused here was damaged, changed by hand, or built by another version.
import type { ParamSchema, ParamsSchema } from '@apackdev/sdk/define';
import { CONTENT_EDIT_POLICIES } from '@apackdev/sdk/framework';
import { parseShortcut, type Shortcut } from '@apackdev/sdk/utils/pure';
import type { FieldType } from '@elmdb/ears';
import { z } from 'zod';

const byName = <T extends z.ZodType>(value: T) => z.record(z.string(), value);
const text = z.string();
const names = z.array(text);
const yes = z.literal(true).optional();
const flag = z.boolean().optional();
/** Plain data that whoever reads it checks: a default, a JSON Schema */
const data = byName(z.unknown());
const event = z.looseObject({ type: text });
const shortcut = z.custom<Shortcut>(
  (keys) => typeof keys === 'string' && parseShortcut(keys) === keys,
  'Must be a shortcut, as cmd+shift+p is',
);

/** One value a script takes or a flow event carries. A JSON Schema may say more of it than its form reads */
const param: z.ZodType<ParamSchema> = z.lazy(() =>
  z.looseObject({
    type: z.union([text, names]).optional(),
    title: text.optional(),
    description: text.optional(),
    // Not `z.unknown()` alone, which has the key be there
    default: z.unknown().optional(),
    enum: z.array(z.unknown()).optional(),
    examples: names.optional(),
    properties: byName(param).optional(),
    required: names.optional(),
    items: param.optional(),
    additionalProperties: z.union([z.boolean(), param]).optional(),
    anyOf: z.array(param).optional(),
    minimum: z.number().optional(),
    maximum: z.number().optional(),
    multipleOf: z.number().optional(),
    'x-control': text.optional(),
    'x-labels': byName(text).optional(),
    'x-unit': text.optional(),
    'x-placeholder': text.optional(),
    'x-entity': names.optional(),
  }),
);
const params: z.ZodType<ParamsSchema> = param.and(z.looseObject({ type: z.literal('object'), properties: byName(param) }));

const fieldType: z.ZodType<FieldType> = z.lazy(() =>
  z.union([
    z.object({ type: z.enum(['string', 'number', 'boolean', 'any']) }),
    z.object({ type: z.literal('enum'), values: names }),
    z.object({ type: z.literal('ref'), to: names }),
    z.object({ type: z.literal('list'), of: fieldType }),
  ]),
);

const entity = z.strictObject({
  required: names,
  fields: byName(fieldType.and(z.object({ optional: flag, nullable: flag }))).optional(),
  defaults: data.optional(),
  shortCode: text.optional(),
  indexes: names.optional(),
  search: z.strictObject({ fields: byName(z.number()), stem: text.optional() }).optional(),
  embed: z
    .strictObject({ from: names, chunk: z.enum(['whole', 'paragraph', 'heading']).optional(), model: text, dims: z.number() })
    .optional(),
  substrings: names.optional(),
  changeOrder: flag,
});

const rank = z.strictObject({
  types: names,
  relations: names,
  direction: z.enum(['out', 'in', 'both']).optional(),
  weights: flag,
  damping: z.number().optional(),
  tolerance: z.number().optional(),
});

const settings = z.strictObject({
  schema: data,
  defaults: data,
  title: text,
  layout: z
    .array(
      z.union([
        z.strictObject({ title: text.optional(), fields: names }),
        z.strictObject({ title: text.optional(), component: text, fields: names.optional() }),
      ]),
    )
    .optional(),
  form: yes,
});

const surface = z.strictObject({
  label: text,
  icon: text,
  default: yes,
  defaultVisible: flag,
  isPinned: flag,
  palette: z
    .array(
      z.strictObject({
        id: text,
        title: text,
        shortcut: shortcut.optional(),
        everywhere: yes,
        when: text.optional(),
        event,
        released: event.optional(),
        repeats: yes,
      }),
    )
    .optional(),
  options: z.strictObject({ headerClass: text.optional() }).optional(),
  page: yes,
  canvas: z.union([z.literal(true), names]).optional(),
  panel: yes,
  chat: yes,
  chrome: yes,
  fallbackPanel: z.strictObject({ label: text, toggle: z.strictObject({ type: text }) }).optional(),
  opens: names.optional(),
});

const references = z.strictObject({
  types: byName(
    z.strictObject({
      category: text,
      icon: text,
      svgElements: z.array(
        z.union([z.tuple([z.literal('path'), z.strictObject({ d: text })]), z.tuple([z.enum(['rect', 'circle']), byName(text)])]),
      ),
    }),
  ),
  categories: byName(z.strictObject({ label: text, icon: text })),
});

const step = z.strictObject({ label: text, icon: text, description: text.optional(), params, output: param.optional() });

const feature = z.strictObject({
  description: text,
  designation: text.optional(),
  entities: byName(entity).optional(),
  relations: byName(z.strictObject({ acyclic: flag, key: names.optional(), weighted: yes })).optional(),
  roles: names.optional(),
  ranks: byName(rank).optional(),
  settings: settings.optional(),
  views: names.optional(),
  commands: names.optional(),
  system: yes,
  search: yes,
  attention: yes,
  surface: surface.optional(),
  services: names.optional(),
  projections: names.optional(),
  flowEvents: byName(param).optional(),
  references: references.optional(),
  steps: byName(step).optional(),
  artifacts: byName(z.strictObject({ icon: text, fe: yes })).optional(),
  blocks: byName(z.strictObject({ kind: z.enum(['display', 'input']).optional(), generateAsideText: yes, fe: yes })).optional(),
});

const described = { id: text, label: text, description: text.optional() };
const migrations = byName(text).optional();

export const ManifestSchema = z.strictObject({
  id: text,
  name: text,
  version: text,
  description: text.optional(),
  license: text.optional(),
  hostVersion: text.optional(),
  features: byName(feature),
  settings: byName(settings).optional(),
  scripts: z
    .array(
      z.strictObject({
        ...described,
        kind: z.enum(['action', 'prompt']),
        category: text,
        params,
        output: param.optional(),
        code: text,
      }),
    )
    .optional(),
  flows: z.array(z.strictObject(described)).optional(),
  content: byName(
    z.strictObject({
      onUserEdit: z.enum(CONTENT_EDIT_POLICIES).optional(),
      entities: names,
      identity: names,
      relKind: text.optional(),
      media: yes,
    }),
  ).optional(),
  contentWriters: names.optional(),
  migrations: z.strictObject({ pack: migrations, app: migrations }).optional(),
  documents: yes,
  help: yes,
  dsl: byName(z.strictObject({ globals: byName(text).optional() })).optional(),
  textEditor: byName(z.strictObject({ extensions: names.optional(), popups: names.optional(), isSuggestionActive: yes })).optional(),
  appExtensions: names.optional(),
});
