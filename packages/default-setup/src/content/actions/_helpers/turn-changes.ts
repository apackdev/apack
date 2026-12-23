/**
 * An agent's turn as two copies of its folder's repository. One is of the working tree as the turn starts: what differs
 * from it once the turn ends is what the turn changed, whatever wrote it. The other is of those files as the turn left
 * them, which tells what was done to them since. Both are kept outside the repository by the git engine
 * (`checkpoint`), so taking a turn back puts files as they were and touches nothing of git's.
 */
import type { Services } from '../../../replaced/services.ts';
import type { AgentTurnChanges } from '#features/threads/be/types.ts';

/** A turn's folder, the copy of its working tree taken as the turn started, and when that was */
export type TurnStart = Pick<AgentTurnChanges, 'directory' | 'checkpoint'> & { at: number };

/** A copy of a folder's working tree as a turn starts; nothing where it is in no repository, or it could not be taken */
export async function startOfTurn(services: Services, directory: string | undefined): Promise<TurnStart | undefined> {
  if (!directory) return undefined;
  // Before the copy is taken, so what the user writes while it is counts as written during the turn
  const at = Date.now();
  try {
    return { directory, checkpoint: (await services.cli.git.checkpoint({ cwd: directory })).id, at };
  } catch (error) {
    services.logger.debug('no checkpoint for this turn', { message: (error as Error)?.message });
    return undefined;
  }
}

/**
 * What a turn changed, read as it ends and before the thread's next turn starts, whose changes would read as this
 * one's; nothing when there is no copy to read it against. `edited` is the files the agent's own tools say they wrote
 */
export async function changesOfTurn(
  services: Services,
  start: TurnStart | undefined,
  edited: string[],
): Promise<AgentTurnChanges | undefined> {
  if (!start) return undefined;
  const { at, ...turn } = start;
  const cwd = turn.directory;
  try {
    const changes = await services.cli.git.changedSince(turn.checkpoint, { cwd });
    if (changes.length === 0) return { ...turn, changes };
    const maybeYours = await notTheAgentsAlone(
      services,
      turn.directory,
      changes.map((change) => change.path),
      edited,
      at,
    );
    const ended = await services.cli.git.checkpoint({ cwd, paths: changes.map((change) => change.path) }).catch((error: unknown) => {
      services.logger.warn('the files the turn changed could not be copied as it left them', { message: (error as Error)?.message });
      return undefined;
    });
    return {
      ...turn,
      changes,
      ...(maybeYours.length > 0 && { maybeYours }),
      ...(ended && { ended: { checkpoint: ended.id, notKept: ended.notKept } }),
    };
  } catch (error) {
    services.logger.warn('what the turn changed could not be read', { message: (error as Error)?.message });
    return undefined;
  }
}

/**
 * The files among those changed while a turn ran that may hold the user's work: the ones no tool of the agent's says it
 * wrote, which a command it ran or the user did, and the ones the user changed in the app as well. A file the agent wrote
 * and the user changed too, in another program, can't be told from the agent's own.
 */
async function notTheAgentsAlone(services: Services, cwd: string, changed: string[], edited: string[], since: number): Promise<string[]> {
  const [agents, users] = await Promise.all(
    [edited, services.cli.userChangesSince(since)].map((paths) => services.cli.git.pathsInRepository(paths, { cwd })),
  );
  const written = new Set(agents);
  return changed.filter((path) => !written.has(path) || users.some((each) => path === each || path.startsWith(`${each}/`)));
}
