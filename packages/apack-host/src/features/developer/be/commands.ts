// What the Developer page's feature does when it is asked to.
import { boundEars } from '@apackdev/sdk/ears';
import type { EARS } from '@apackdev/sdk/types';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import type { PackRegistry } from '../../../packs/registry.ts';
import { HOST } from '../../../refs.ts';
import type { CommandsFor } from '../../commands.ts';
import type { DeveloperAsks } from '../asks.ts';
import { QueryTooLongError, runCode } from './console.ts';
import { deleteRow } from './data.ts';
import { saveQuery } from './saved-queries.ts';
import { writeCode } from './write-code.ts';

/** They run in the app whose packs `registry` holds, which says when its data is being replaced */
export function createDeveloperCommands(registry: Pick<PackRegistry, 'claimPackOperation'>): CommandsFor<DeveloperAsks> {
  return {
    runCode: {
      refuses: ['code', 'too-long', 'busy'],
      async run(request, { refuse }) {
        if (request.kind === 'transaction') {
          // What it writes while a backup is read in or the app is emptied would go with the old data. Held no longer than
          // this: its code runs to the end before anything else does
          const claim = registry.claimPackOperation(HOST.developer);
          if (!claim) throw refuse('busy', "Your data is being replaced. Try again when that's done.");
          claim.release();
        }
        try {
          return await runCode(request);
        } catch (error) {
          throw refuse(error instanceof QueryTooLongError ? 'too-long' : 'code', errorMessage(error));
        }
      },
    },
    writeCode: { refuses: ['no-answer'], run: writeCode },
    saveQuery: { run: saveQuery },
    deleteRow: { run: deleteRow },
    rowAsJson: {
      run({ id }) {
        const row = boundEars().getRow(id as EARS.EntityId);
        return row ? JSON.stringify(row, null, 2) : null;
      },
    },
  };
}
