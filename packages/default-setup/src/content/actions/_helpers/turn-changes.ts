/**
 * An agent's turn as two copies of its folder's repository. One is of the working tree as the turn starts: what differs
 * from it once the turn ends is what the turn changed, whatever wrote it. The other is of those files as the turn left
 * them, which tells what was done to them since. Both are kept outside the repository by the git engine
 * (`checkpoint`), so taking a turn back puts files as they were and touches nothing of git's.
 */
import type { Services } from '#generated/services.ts';
import type { AgentTurnChanges } from '#features/threads/be/types.ts';

/** A turn's folder, and the copy of its working tree taken as the turn started */
export type TurnStart = Pick<AgentTurnChanges, 'directory' | 'checkpoint'>;

/** A copy of a folder's working tree as a turn starts; nothing where it is in no repository, or it could not be taken */
export async function startOfTurn(services: Services, directory: string | undefined): Promise<TurnStart | undefined> {
  if (!directory) return undefined;
  try {
    return { directory, checkpoint: (await services.cli.git.checkpoint({ cwd: directory })).id };
  } catch (error) {
    services.logger.debug('no checkpoint for this turn', { message: (error as Error)?.message });
    return undefined;
  }
}

/**
 * What a turn changed, read as it ends and before the thread's next turn starts, whose changes would read as this
 * one's; nothing when there is no copy to read it against
 */
export async function changesOfTurn(services: Services, start: TurnStart | undefined): Promise<AgentTurnChanges | undefined> {
  if (!start) return undefined;
  const cwd = start.directory;
  try {
    const changes = await services.cli.git.changedSince(start.checkpoint, { cwd });
    if (changes.length === 0) return { ...start, changes };
    const ended = await services.cli.git.checkpoint({ cwd, paths: changes.map((change) => change.path) }).catch((error: unknown) => {
      services.logger.warn('the files the turn changed could not be copied as it left them', { message: (error as Error)?.message });
      return undefined;
    });
    return { ...start, changes, ...(ended && { ended: { checkpoint: ended.id, notKept: ended.notKept } }) };
  } catch (error) {
    services.logger.warn('what the turn changed could not be read', { message: (error as Error)?.message });
    return undefined;
  }
}
