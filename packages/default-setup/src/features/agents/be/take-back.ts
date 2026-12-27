// Taking a turn back: the files an agent's turn changed go back to how they were as it started, from the copy taken
// then. What it changed or deleted is put back, what it made is removed, and no other file is touched. How that went is
// said in the turn's diff, which every window shows.
import { createLogger } from '@apackdev/sdk/events';
import type { CommandScope } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { getField, transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { tell } from '#generated/events.ts';
import { chatCommands } from '#features/threads/be/repository/index.ts';
import { cliService } from '#features/code/be/services/cli.ts';
import type { AgentTurnChanges, DiffArtifactContent, TurnTakenBack } from '#features/threads/be/types.ts';

const logger = createLogger('agents');

export interface TakeBackArgs {
  /** The diff of the turn */
  artifactId: IdOf;
  /** The files with changes of the user's own that they agreed to lose */
  overwrite?: string[];
}

/**
 * A file that may hold the user's own work is asked about first, whether it was changed again since the turn ended or by
 * something else than the agent's tools while it ran: nothing is put back, and the turn's diff names those files. One the
 * user was not asked about is asked about again.
 */
export async function takeBack(
  { artifactId, overwrite = [] }: TakeBackArgs,
  { refuse }: Pick<CommandScope<'gone'>, 'refuse'>,
): Promise<void> {
  const content = getField(artifactId, 'content') as DiffArtifactContent | undefined;
  if (!content?.turn) throw refuse('gone', 'The changes from this turn are no longer available');
  const { taken: _before, ...turn } = content.turn;
  const say = (taken: TurnTakenBack) =>
    transact(() => chatCommands.updateArtifact(artifactId, { content: { ...content, turn: { ...turn, taken } } }));

  const paths = turn.changes.map(({ path }) => path);
  try {
    const since = await changedSince(turn, paths);
    const during = (turn.maybeYours ?? []).filter((path) => !since.includes(path));
    if ([...since, ...during].some((path) => !overwrite.includes(path))) return void say({ outcome: 'asked', since, during });
    await cliService.git.restoreCheckpoint(turn.checkpoint, { cwd: turn.directory, paths });
  } catch (error) {
    logger.warn('a turn could not be taken back', { error: errorMessage(error) });
    return void say({ outcome: 'failed', why: errorMessage(error) });
  }
  // The files changed with no file event for each
  tell('code', { type: 'CHECK_FOR_EXTERNAL_CHANGES' });
  say({ outcome: 'done' });
}

/** Which of a turn's files are not as it left them, with those whose state then is not known */
async function changedSince({ ended, directory }: AgentTurnChanges, paths: string[]): Promise<string[]> {
  if (!ended) return paths;
  const changes = await cliService.git.changedSince(ended.checkpoint, { cwd: directory, paths });
  const changed = new Set([...changes.map(({ path }) => path), ...ended.notKept]);
  return paths.filter((path) => changed.has(path));
}
