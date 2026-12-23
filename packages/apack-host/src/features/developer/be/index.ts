import type { PackRegistry } from '../../../packs/registry.ts';
import { createDeveloperCommands } from './commands.ts';
import { developerViews } from './views.ts';

/** The Developer page's feature in the app whose packs `registry` holds: what it does when asked, and what windows follow */
export const createDeveloper = (registry: Pick<PackRegistry, 'claimPackOperation'>) => ({
  commands: createDeveloperCommands(registry),
  views: developerViews,
});
