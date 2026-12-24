// The packs' end, which the app's stop and an app reset (services.appData.reset()) wait for before the data goes
import type { PackLifecycleHooks } from '@apackdev/sdk/framework';
import { createLogger } from '@apackdev/sdk/logger';
import { answerWhileWorking, processWork } from '@apackdev/sdk/progress';

const logger = createLogger('host-runtime');

/**
 * How long what is still ending may go without doing any work before it is left behind. Less than Electron main gives the
 * process to end (`SHUTDOWN_TIMEOUT`, `packages/main/src/modules/api-server/config.ts`), so that when a pack is stuck as
 * the app closes, the logs say so and the databases are closed.
 */
const ENDING_IDLE_MS = 3_000;

/** Waits for what was told to stop, for as long as the process does any work. One that is stuck, or failed, is logged */
export async function untilEnded(part: string, end: Promise<unknown>): Promise<void> {
  try {
    await answerWhileWorking(end, { work: processWork(process.pid), what: `One of ${part}`, idleMs: ENDING_IDLE_MS });
  } catch (error) {
    logger.error(`Stopping ${part} failed`, { error });
  }
}

/**
 * Has packs that stop end what they have going (`onShutdown`), each of them at once. Settles when those that returned a
 * promise have ended too; one that failed is logged
 */
export async function shutDownPacks(lifecycles: Iterable<PackLifecycleHooks | null | undefined>): Promise<void> {
  const ends = [...lifecycles].map(async (lifecycle) => {
    try {
      await lifecycle?.onShutdown?.();
    } catch (error) {
      logger.error('A pack failed as it stopped', { error });
    }
  });
  await Promise.all(ends);
}
