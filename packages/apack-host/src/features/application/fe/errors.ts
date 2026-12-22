// What the user is told when something fails.
import type { ShellHandlers } from './shell-scope.ts';

export const errorHandlers = {
  NOTIFY_ERROR: (event, { tell }) => {
    tell({ peer: 'shellNotify' }, { type: 'ERROR', title: event.title, detail: event.detail });
  },

  BACKEND_ERROR: (event, { tell }) => {
    tell({ peer: 'shellNotify' }, { type: 'ERROR_PAGE', title: 'Something went wrong', detail: event.error });
    return { at: 'error' };
  },

  SYSTEM_ERROR: (event, { tell }) => {
    // A diagnostic is for whoever is building the app or a pack, and it is already in the Logs surface.
    if (event.severity === 'diagnostic') return;
    if (event.severity === 'fatal') {
      tell(
        { peer: 'shellNotify' },
        {
          type: 'ERROR_PAGE',
          title: event.title ?? 'Something went wrong',
          detail: { message: event.message, stack: event.stack },
        },
      );
      return;
    }
    tell(
      { peer: 'shellNotify' },
      {
        type: 'ERROR',
        title: event.title ?? 'Something went wrong',
        detail: event.message,
      },
    );
  },
} satisfies ShellHandlers;
