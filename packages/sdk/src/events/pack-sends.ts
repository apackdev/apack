// What a pack sends, by the names of its features: its `#generated/events`.
import type { PackSends } from '../generated/index.ts';
import { resolveName } from '../ids/refs.ts';
import { createSends } from './index.ts';

/** The sends of pack `packId`. A bare name is a feature of its own, and every message says which pack sent it */
export function packSends<Net extends { systems: object; surfaces: object }, FlowEvents extends object = {}>(
  packId: string,
): PackSends<Net, FlowEvents> {
  return createSends({ resolve: (name) => resolveName(name, packId), by: packId }) as unknown as PackSends<Net, FlowEvents>;
}
