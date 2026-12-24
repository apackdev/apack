// What the app ships among the scripts, as a user made it over.
import type { CommandScope } from '@apackdev/sdk/define';
import { transact } from '#generated/ears.ts';
import { packId } from '#generated/ref.ts';
import { change } from '#features/scripts/commands.ts';

const scope: Pick<CommandScope<'not-found'>, 'refuse'> = {
  refuse: (_kind, message) => {
    throw new Error(message);
  },
};

/** Has a shipped script, by its id in the pack, do what `code` says from now on */
export const writeAnew = (name: string, code: string): void =>
  transact(() => change({ id: `${packId}/${name}`, changes: { code } }, scope as CommandScope<'not-found'>));
