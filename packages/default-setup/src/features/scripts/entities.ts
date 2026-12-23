import { choice, entity, json, optional, text, type ParamSchema, type ParamsSchema, type RowOf } from '@apackdev/sdk/define';

/** A script the user wrote, or what they made of a shipped one. Those the packs ship are code, and have no row */
export const Script = entity(
  {
    kind: choice({ options: ['action', 'prompt'] }),
    label: text(),
    description: optional(text()),
    /** What the lists group it under */
    category: text(),
    params: json<ParamsSchema>(),
    output: optional(json<ParamSchema>()),
    code: text(),
    /** The shipped script it takes the place of, and the code that one had when the user began */
    overrides: optional(json<{ id: string; code: string }>()),
  },
  { shortCode: 'SCR' },
);
export type Script = RowOf<typeof Script>;
