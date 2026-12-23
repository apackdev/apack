import type { EARS } from '@elmdb/ears';
import { boundEars } from '@apackdev/sdk/ears';
import type { CommandsFor } from '../../commands.ts';
import type { ApplicationAsks } from '../asks.ts';

export const applicationCommands: CommandsFor<ApplicationAsks> = {
  entityExists: {
    run: ({ id }) =>
      typeof id === 'string'
      && id.includes('-')
      && boundEars()
        .query.ids(id as EARS.EntityId)
        .exists(),
  },
};
