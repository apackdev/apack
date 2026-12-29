import type { AppEnvironment } from '@apackdev/sdk/utils';
import { undoInterruptedRestore } from '@apackdev/host/backup';
import { findRunningApp, holdDatabaseWriteLock } from '@apackdev/host/database';

/** Hold the app's storage lock across pack placement and its installation record update. */
export async function withPackMutation<T>(context: AppEnvironment, command: string, run: () => Promise<T>): Promise<T> {
  using _lock = holdDatabaseWriteLock(context.userDataDir, `apack pack ${command}`);
  if (findRunningApp(context)) throw new Error(`Quit the app before changing its installed packs (${command}).`);
  // Whether a pack fits is asked of the settings the person chose, which are in the data
  undoInterruptedRestore(context.userDataDir, (message) => console.warn(message));
  return await run();
}
