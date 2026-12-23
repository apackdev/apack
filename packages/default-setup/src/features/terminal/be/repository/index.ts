import { create, write, query } from '#generated/ears.ts';

import type { IdOf } from '@apackdev/sdk/define';

import { createLogger } from '@apackdev/sdk/logger';
import type { Terminal } from '../../entities.ts';

const logger = createLogger('code');

export const terminalQueries = {
  byId: (id: IdOf): Terminal | undefined => {
    return query.ids(id).ofType('Terminal').pickOne() ?? undefined;
  },

  /**
   * The terminals there are — which is every row, because **a closed one leaves none** (L3). A query leaves
   * out the trash, and `markClosed` puts a row there, so there is no `active` attribute to filter on and no
   * second record of whether a terminal exists.
   */
  all: (): Terminal[] => {
    return query('Terminal').pickAll();
  },
};

export const terminalCommands = {
  /** Records a terminal the service started, under the id it took for it (`newId`) */
  create: (
    terminal: Pick<Terminal, 'title' | 'shell' | 'cwd' | 'cols' | 'rows' | 'session' | 'target'> & { id: IdOf<'Terminal'> },
  ): IdOf => {
    return create('Terminal', terminal).id();
  },

  /**
   * Records the broker session this terminal's shell is running in.
   *
   * Written whenever the shell is replaced, because a stored id that names the *previous* session is the one
   * case the offer-and-fall-back rule cannot save: the broker would answer for it and this process would
   * take up a session no terminal is showing.
   */
  recordSession: (id: IdOf, session: string): void => {
    if (!query.ids(id).exists()) {
      logger.error(`Terminal ${id} not found`);
      return;
    }

    write(id).setMany({ session });
  },

  rename: (id: IdOf, customTitle: string): void => {
    if (!query.ids(id).exists()) {
      logger.error(`Terminal ${id} not found`);
      return;
    }

    write(id).setMany({
      customTitle,
    });
  },

  /** Records how far into `session`'s status records the person has looked */
  recordStatusSeen: (id: IdOf, session: string, changed: number): void => {
    if (!query.ids(id).exists()) return;

    write(id).setMany({ statusSeenSession: session, statusSeenChanged: changed });
  },

  updateCwd: (id: IdOf, cwd: string, title?: string): void => {
    if (!query.ids(id).exists()) {
      logger.error(`Terminal ${id} not found`);
      return;
    }

    // Update title if provided (when no customTitle is set)
    write(id).setMany({ cwd, ...(title && { title }) });
  },

  /**
   * The terminal is gone, so its row goes to the trash — **the one way a Terminal row ends** (L3).
   *
   * It used to set `active: false` and a `closedAt` nothing ever read, leaving a row behind for every
   * terminal the user had ever opened; beside it sat an unreached `delete` that did the trashing. Nothing
   * reads a closed terminal: `restoreAll` opens what the query answers, and that is the whole of what a row
   * is for. So there is one path, and it removes the record rather than annotating it.
   */
  markClosed: (id: IdOf): void => {
    // **Already gone is the desired state, not an error.** A kill closes the row and the exit that follows
    // closes it again; so does a restore that failed after its session had already exited. The row being
    // absent is what this call is for
    if (!query.ids(id).exists()) return;

    write(id).trash();
  },
};
