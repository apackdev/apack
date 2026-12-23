// What the app does with its settings when it is asked to: each change is stored, or refused with what is wrong with it.
import { boundHost } from '@apackdev/sdk/runtime/internals';
import { untypedTell } from '@apackdev/sdk/events';
import type { CommandScope } from '@apackdev/sdk/framework';
import { AppDataBusyError, _settingsAdmin as settings } from '@apackdev/sdk/services';
import type { CommandsFor } from '../../commands.ts';
import type { SettingsAsks } from '../asks.ts';
import { SettingsRefusedError } from '../document.ts';

/** A change the store takes, or refuses with the problems the form that asked shows */
const change = <A>(store: (args: A) => void) => ({
  refuses: ['refused'] as const,
  run(args: A, { refuse }: CommandScope): void {
    try {
      store(args);
    } catch (error) {
      if (error instanceof SettingsRefusedError) throw refuse('refused', error.problems.join('; '), { problems: error.problems });
      throw error;
    }
  },
});

export const settingsCommands: CommandsFor<SettingsAsks> = {
  update: change(({ target, path, value, condition }) => settings().set(target, path, value, condition)),
  reset: change(({ target }) => settings().reset(target)),
  resetAll: change(() => settings().resetAll()),
  replace: change(({ data, condition }) => settings().replaceAll(data, condition)),
  recover: change(({ request }) => settings().recover(request)),
  resetApp: {
    refuses: ['busy'],
    async run(_args, { refuse }) {
      try {
        await boundHost().services.appData.reset();
      } catch (error) {
        if (error instanceof AppDataBusyError) throw refuse('busy', error.message);
        throw error;
      }
      // Every system hears that the data was replaced. The brain has runs to stop and flows to start besides
      untypedTell({ role: 'brain' }, { type: 'RESTART_BRAIN' });
    },
  },
};
