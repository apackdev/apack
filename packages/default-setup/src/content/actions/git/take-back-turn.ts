/**
 * Take Back Turn — puts the files an agent's turn changed back as they were when it started, from the copy taken then:
 * what it changed or deleted is put back, what it made is removed, and no other file is touched. Raised from the turn's
 * diff artifact (`user.turn.takeBack`), which is told how it went.
 *
 * A file that may hold the user's own work is asked about first, whether it was changed again since the turn ended or by
 * something else than the agent's tools while it ran: nothing is put back, and the artifact names those files. The
 * user's answer comes back as `overwrite`, the files they were shown, and one they were not is asked about
 * again.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '../../../replaced/services.ts';
import type { AgentTurnChanges, DiffArtifactContent } from '#features/threads/be/types.ts';

export const meta: ActionMeta = {
  label: 'Take Back Turn',
  description: "Puts the files an agent's turn changed back as they were when it started.",
  category: 'git',
  input: {
    artifactId: { type: 'string', description: "The turn's diff artifact", required: true },
    overwrite: { type: 'array', description: 'Files with changes of their own that the user agreed to lose', required: false },
  },
};

export async function action(params: { artifactId: EntityId; overwrite?: string[] }, services: Services) {
  const { artifactId, overwrite } = params;
  const content = artifactId ? (services.artifact.contentOf(artifactId) as DiffArtifactContent | undefined) : undefined;
  const turn = content?.turn;
  if (!content || !turn) return { success: false, reason: 'not the diff of a turn' };

  const record = (
    outcome: Pick<NonNullable<DiffArtifactContent['turn']>, 'takenBack' | 'changedSince' | 'changedDuring' | 'notTakenBack'>,
  ) =>
    services.artifact.update(artifactId, {
      content: {
        ...content,
        turn: { ...turn, takenBack: undefined, changedSince: undefined, changedDuring: undefined, notTakenBack: undefined, ...outcome },
      },
    });
  const paths = turn.changes.map((change) => change.path);
  try {
    const changedSince = await changedSinceTurn(services, turn, paths);
    const changedDuring = (turn.maybeYours ?? []).filter((path) => !changedSince.includes(path));
    if ([...changedSince, ...changedDuring].some((path) => !overwrite?.includes(path))) {
      const asked = { ...(changedSince.length > 0 && { changedSince }), ...(changedDuring.length > 0 && { changedDuring }) };
      record(asked);
      return { success: false, ...asked };
    }
    await services.cli.git.restoreCheckpoint(turn.checkpoint, { cwd: turn.directory, paths });
  } catch (error) {
    const reason = (error as Error)?.message || 'the files could not be put back';
    services.logger.warn('the turn could not be taken back', { message: reason });
    record({ notTakenBack: reason });
    return { success: false, reason };
  }
  // The windows read the repository again: the files changed with no file event for each
  services.emitter.tell('default-setup/code', { type: 'CHECK_FOR_EXTERNAL_CHANGES' });
  record({ takenBack: true });
  return { success: true };
}

/** Which of a turn's files are not as it left them, with those whose state then is not known */
async function changedSinceTurn(services: Services, turn: AgentTurnChanges, paths: string[]): Promise<string[]> {
  if (!turn.ended) return paths;
  const changes = await services.cli.git.changedSince(turn.ended.checkpoint, { cwd: turn.directory, paths });
  const changed = new Set([...changes.map((change) => change.path), ...turn.ended.notKept]);
  return paths.filter((path) => changed.has(path));
}
