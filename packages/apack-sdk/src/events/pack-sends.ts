// What a pack sends, by the names of its features: its `#generated/events`.
import type { PackSends } from '../generated/index.ts';
import { resolveName } from '../ids/refs.ts';
import { createSends, type AskOptions } from './index.ts';

/** The sends of pack `packId`. A bare name is a feature of its own, and every message says which pack sent it */
export function packSends<Net extends { systems: object; surfaces: object }, FlowEvents extends object = {}>(
  packId: string,
): PackSends<Net, FlowEvents> {
  const { ask, ...sends } = createSends({ resolve: (name) => resolveName(name, packId), from: packId });
  return {
    ...sends,
    ask: (feature: string, name: string, args?: object, options?: AskOptions) => ask(feature, { ...args, type: name }, options),
  } as unknown as PackSends<Net, FlowEvents>;
}
