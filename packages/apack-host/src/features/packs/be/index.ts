import type { PackRegistry } from '../../../packs/registry.ts';
import type { PackBusTarget } from '../../../packs/runtime/lifecycle.ts';
import { createPacksCommands } from './commands.ts';
import { createPackViews } from './views.ts';

/** The packs feature over the packs in `registry`, which run on `bus`: what it does when asked, and what windows follow */
export function createPacks(registry: PackRegistry, bus: PackBusTarget) {
  const { views, refresh } = createPackViews(registry);
  return { views, commands: createPacksCommands(registry, bus, refresh) };
}
