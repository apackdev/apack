// What the app does with its settings when it is asked to: each change is stored, or refused with what is wrong with it.
import type { CommandScope } from '@apackdev/sdk/framework';
import { _settingsAdmin as settings } from '@apackdev/sdk/services';
import type { CommandsFor } from '../../commands.ts';
import type { SettingsChanges } from '../asks.ts';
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

export const settingsCommands: CommandsFor<SettingsChanges> = {
  update: change(({ target, path, value, condition }) => settings().set(target, path, value, condition)),
  reset: change(({ target, path }) => settings().reset(target, path)),
  resetAll: change(() => settings().resetAll()),
  replace: change(({ data, condition }) => settings().replaceAll(data, condition)),
  recover: change(({ request }) => settings().recover(request)),
};
