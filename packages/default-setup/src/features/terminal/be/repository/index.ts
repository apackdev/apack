import { create, query, trash, update, upsert } from '#generated/ears.ts';

import type { IdOf, NewOf } from '@apackdev/sdk/define';

import { createLogger } from '@apackdev/sdk/events';
import type { Terminal } from '../../entities.ts';

const logger = createLogger('code');

export const terminalQueries = {
  byId: (id: IdOf): Terminal | undefined => {
    return query.ids(id).ofType('Terminal').first() ?? undefined;
  },

  /**
   * The terminals there are — which is every row, because **a closed one leaves none**. A query leaves
   * out the trash, and `markClosed` puts a row there, so there is no `active` attribute to filter on and no
   * second record of whether a terminal exists.
   */
  all: (): Terminal[] => {
    return query.of('Terminal').all();
  },
};

export const terminalCommands = {
  /** Records a terminal the service started, under the id it took for it (`newId`) */
  create: (terminal: Pick<Terminal, 'title' | 'shell' | 'cwd' | 'session' | 'recorded' | 'target'> & { id: IdOf<'Terminal'> }): IdOf => {
    return create('Terminal', terminal);
  },

  /** Records a terminal as it is now, whether or not the data that took the place of the old has a row of it */
  putBack: (terminal: NewOf<typeof Terminal> & { id: IdOf<'Terminal'> }): void => {
    upsert('Terminal', terminal);
  },

  /**
   * Records the broker session this terminal's shell is running in.
   *
   * Written whenever the shell is replaced, because a stored id that names the *previous* session is the one
   * case the offer-and-fall-back rule cannot save: the broker would answer for it and this process would
   * take up a session no terminal is showing.
   */
  recordSession: (id: IdOf, session: string, recorded: boolean): void => {
    if (!query.ids(id).exists()) {
      logger.error(`Terminal ${id} not found`);
      return;
    }

    update(id, { session, recorded });
  },

  rename: (id: IdOf, customTitle: string): void => {
    if (!query.ids(id).exists()) {
      logger.error(`Terminal ${id} not found`);
      return;
    }

    update(id, { customTitle });
  },

  /** Records how far into `session`'s status records the person has looked */
  recordStatusSeen: (id: IdOf, session: string, changed: number): void => {
    if (!query.ids(id).exists()) return;

    update(id, { statusSeenSession: session, statusSeenChanged: changed });
  },

  updateCwd: (id: IdOf, cwd: string, title?: string): void => {
    if (!query.ids(id).exists()) {
      logger.error(`Terminal ${id} not found`);
      return;
    }

    // Update title if provided (when no customTitle is set)
    update(id, { cwd, ...(title && { title }) });
  },

  /**
   * The terminal is gone, so its row goes to the trash: **the one way a Terminal row ends**. Nothing reads a
   * closed terminal, so there is nothing to keep of it: a row is there for its terminal to come back from.
   */
  markClosed: (id: IdOf): void => {
    // **Already gone is the desired state, not an error.** A kill closes the row and the exit that follows
    // closes it again; so does a restore that failed after its session had already exited. The row being
    // absent is what this call is for
    if (!query.ids(id).exists()) return;

    trash(id);
  },
};
