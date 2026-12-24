// What a turn changed, read from two copies of its folder's repository: one as the turn started, and one, of the files
// that differ from it, as the turn left them. What the user had not committed is in both, and what is done after is in
// neither. The git engine keeps them outside the repository, so taking a turn back touches nothing of git's.
import { createLogger } from '@apackdev/sdk/events';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { cliService } from '#features/code/be/services/cli.ts';
import type { AgentTurnChanges, DiffArtifactContent } from '#features/threads/be/types.ts';
import { parseUnifiedDiff } from './parse-diff.ts';

const logger = createLogger('agents');

/** A turn's folder, the copy taken of it, and when that was */
export interface TurnStart extends Pick<AgentTurnChanges, 'directory' | 'checkpoint'> {
  at: number;
}

/** Copies a folder as a turn starts; nothing where it is in no repository, or could not be copied */
export async function startOfTurn(directory: string): Promise<TurnStart | undefined> {
  // Taken first, so what the user writes while the copy is made counts as written during the turn
  const at = Date.now();
  try {
    return { directory, checkpoint: (await cliService.git.checkpoint({ cwd: directory })).id, at };
  } catch (error) {
    logger.debug('no copy of the folder of this turn', { directory, error: errorMessage(error) });
    return undefined;
  }
}

/**
 * The diff of a turn that is over, as the artifact it is kept in; nothing for one that changed nothing. `edited` are the
 * files the agent's own tools say they wrote, which is all that is known where there is no copy to read against. Read
 * before the thread's next turn starts, whose changes would read as this one's.
 */
export async function diffOfTurn(
  start: TurnStart | undefined,
  { folder, edited }: { folder: string; edited: string[] },
): Promise<{ title: string; content: DiffArtifactContent } | undefined> {
  const turn = start && (await changesSince(start, edited));
  const { files, summary } = await textOf(turn, folder, edited).catch((error: unknown) => {
    logger.warn('the text of what a turn changed could not be read', { error: errorMessage(error) });
    return NO_TEXT;
  });
  // What the turn changed is listed, and can be taken back, whether or not its text can be shown
  const changed = files.length > 0 ? files : (turn?.changes ?? []);
  if (changed.length === 0) return undefined;
  return { title: titleOf(changed.map(({ path }) => path)), content: { files, summary, ...(turn && { turn }) } };
}

async function changesSince({ at, directory, checkpoint }: TurnStart, edited: string[]): Promise<AgentTurnChanges | undefined> {
  const { git } = cliService;
  const cwd = directory;
  try {
    const changes = await git.changedSince(checkpoint, { cwd });
    if (changes.length === 0) return { directory, checkpoint, changes };
    const paths = changes.map(({ path }) => path);
    const maybeYours = await notTheAgentsAlone(cwd, paths, edited, at);
    const ended = await git.checkpoint({ cwd, paths }).catch((error: unknown) => {
      logger.warn('the files a turn changed could not be copied as it left them', { error: errorMessage(error) });
      return undefined;
    });
    return {
      directory,
      checkpoint,
      changes,
      ...(maybeYours.length > 0 && { maybeYours }),
      ...(ended && { ended: { checkpoint: ended.id, notKept: ended.notKept } }),
    };
  } catch (error) {
    logger.warn('what a turn changed could not be read', { error: errorMessage(error) });
    return undefined;
  }
}

/**
 * The files changed while a turn ran that may hold the user's work: the ones no tool of the agent's says it wrote, which
 * a command it ran or the user did, and the ones the user changed in the app as well. A file the agent wrote and the
 * user changed too, in another program, can't be told from the agent's own.
 */
async function notTheAgentsAlone(cwd: string, changed: string[], edited: string[], since: number): Promise<string[]> {
  const [agents, users] = await Promise.all(
    [edited, cliService.userChangesSince(since)].map((paths) => cliService.git.pathsInRepository(paths, { cwd })),
  );
  const written = new Set(agents);
  return changed.filter((path) => !written.has(path) || users.some((each) => path === each || path.startsWith(`${each}/`)));
}

type TurnText = Pick<DiffArtifactContent, 'files' | 'summary'>;

const NO_TEXT: TurnText = { files: [], summary: 'No text to show' };

/** What a turn changed, from the one copy to the other. A file that was too large to copy has no text */
async function textOf(turn: AgentTurnChanges | undefined, folder: string, edited: string[]): Promise<TurnText> {
  const { git } = cliService;
  if (!turn) return edited.length > 0 ? parseUnifiedDiff(await git.readDiff(edited, { cwd: folder })) : NO_TEXT;
  const { checkpoint, directory, ended, changes } = turn;
  if (!ended) return NO_TEXT;
  const paths = changes.map(({ path }) => path).filter((path) => !ended.notKept.includes(path));
  const parsed = parseUnifiedDiff(await git.diffBetween(checkpoint, ended.checkpoint, { cwd: directory, paths }));
  return parsed.files.length > 0 ? parsed : NO_TEXT;
}

/** `[Diff][2] a.ts, b.ts`, with as many of the names as fit in 80 characters */
function titleOf(paths: string[]): string {
  const prefix = `[Diff][${paths.length}] `;
  const [first = '', ...rest] = paths.map((path) => path.split('/').pop() ?? path);
  let named = first;
  for (const name of rest) {
    // Room for the mark that says there are more
    if (prefix.length + named.length + name.length + 3 > 80) return `${prefix}${named}…`;
    named += `, ${name}`;
  }
  return prefix + named;
}
