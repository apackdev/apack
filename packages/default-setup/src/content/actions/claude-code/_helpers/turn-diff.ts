/** The diff artifact an agent's turn leaves: what it changed, file by file, and what taking it back needs */

import type { Services, EntityId } from '../../../../replaced/services.ts';
import type { AgentTurnChanges, DiffArtifactContent } from '#features/threads/be/types.ts';
import { parseUnifiedDiff } from '../../../../features/agents/be/parse-diff.ts';

interface FinishedTurn {
  threadId: EntityId;
  /** Every file the turn changed, whatever wrote it. Absent where there was no copy to read that against */
  turn?: AgentTurnChanges;
  /** The files the agent's own tools wrote, which is all that is known of a turn without `turn` */
  mutatedPaths?: string[];
  /** The folder of a turn without `turn` */
  cwd?: string;
}

type TurnText = Pick<DiffArtifactContent, 'files' | 'summary'>;

const NO_TEXT: TurnText = { files: [], summary: 'No text to show' };

/** Puts what a turn changed in a diff artifact on its thread; nothing for a turn that changed nothing */
export async function createTurnDiff(services: Services, finished: FinishedTurn): Promise<EntityId | undefined> {
  const { threadId, turn } = finished;
  // What the turn changed is listed, and can be taken back, whether or not its text can be shown
  const text = await readTurnText(services, finished).catch((error: unknown) => {
    services.logger.warn('the text of what the turn changed could not be read', { message: (error as Error)?.message });
    return NO_TEXT;
  });
  if (text.files.length === 0 && !turn?.changes.length) return undefined;

  try {
    return services.artifact.create({
      artifactType: 'diff',
      title: titleOf(text.files.length > 0 ? text.files : turn!.changes),
      content: { ...text, ...(turn && { turn }) } satisfies DiffArtifactContent,
      threadId,
    }).artifactId;
  } catch (error) {
    // The thread was deleted meanwhile
    services.logger.warn("the turn's diff could not be kept", { message: (error as Error)?.message });
    return undefined;
  }
}

/**
 * The text of what a turn changed, from the copy of its files taken as it started to the one taken as it ended: what the
 * user had not committed is in both, and what was done since is in neither. A file no copy was kept of has no text.
 */
async function readTurnText(services: Services, { turn, mutatedPaths, cwd }: FinishedTurn): Promise<TurnText> {
  if (!turn) return mutatedPaths?.length ? parseUnifiedDiff(await services.cli.git.readDiff(mutatedPaths, { cwd })) : NO_TEXT;

  const { checkpoint, directory, ended, changes } = turn;
  if (!ended) return NO_TEXT;
  const paths = changes.map((change) => change.path).filter((path) => !ended.notKept.includes(path));
  const parsed = parseUnifiedDiff(await services.cli.git.diffBetween(checkpoint, ended.checkpoint, { cwd: directory, paths }));
  return parsed.files.length > 0 ? parsed : NO_TEXT;
}

/** `[Diff][2] a.ts, b.ts`, with as many of the names as fit in 80 characters */
function titleOf(files: { path: string }[]): string {
  const prefix = `[Diff][${files.length}] `;
  const names = files.map((file) => file.path.split('/').pop() ?? file.path);
  let named = names[0] ?? '';
  for (const name of names.slice(1)) {
    // Room for the mark that says there are more
    if (prefix.length + named.length + name.length + 3 > 80) return `${prefix}${named}…`;
    named += `, ${name}`;
  }
  return prefix + named;
}
