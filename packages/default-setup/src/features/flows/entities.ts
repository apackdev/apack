import { bool, entity, json, number, optional, text, type FlowDefinition, type FlowTrigger, type RowOf } from '@apackdev/sdk/define';

/** A flow the user made, or what they made of a shipped one. Those the packs ship are code, and have no row */
export const Flow = entity(
  {
    label: text(),
    description: optional(text()),
    /** What starts it, each with the steps it then takes */
    triggers: json<FlowTrigger[]>({ default: [] }),
    /** Whether it starts by itself */
    enabled: bool({ default: false }),
    /** Another with each save, so an editor can tell that what it started from is no longer what is there */
    revision: number({ default: 0 }),
    /** The shipped flow it takes the place of, as that was when the user began */
    overrides: optional(json<FlowDefinition>()),
  },
  { shortCode: 'FLW' },
);
export type Flow = RowOf<typeof Flow>;
