import { transact } from '#generated/ears.ts';
import { memoCommands } from './repository.ts';

export const memoStamp = {
  write: (text: string) => transact(() => memoCommands.add(text)),
};
