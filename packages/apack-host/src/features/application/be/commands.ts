import type { EARS } from '@elmdb/ears';
import { boundEars } from '@apackdev/sdk/ears';
import { appState } from '../../../app-state/index.ts';
import type { CommandsFor } from '../../commands.ts';
import type { ApplicationAsks } from '../asks.ts';
import { withUse } from '../uses.ts';

export const applicationCommands: CommandsFor<ApplicationAsks> = {
  entityExists: {
    run: ({ id }) =>
      typeof id === 'string'
      && id.includes('-')
      && boundEars()
        .query.ids(id as EARS.EntityId)
        .exists(),
  },
  countUse: {
    run: ({ key }) => appState.update({ uses: withUse(appState.get().uses, key, Date.now()) }),
  },
};
