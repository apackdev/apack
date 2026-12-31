// Whether an agent may go by what the repository it works in names: programs that run as it starts, and settings that could do
// harm. Its user says so once for a repository, and Git goes by the same word (`sourceControl/be/trust.ts`). Until then a turn
// asks before it starts, and whatever is done with a session outside a turn goes without. Nobody is asked about a folder that
// is added to a session: it was added for its files, and until it is trusted the agent has those alone.
import * as path from 'node:path';
import { redactSecretText } from '@apackdev/sdk/utils/pure';
import { realPathOf } from '#features/code/be/utils/real-path.ts';
import { checkoutOf } from '#features/sourceControl/be/checkout.ts';
import { withRepository } from '#features/sourceControl/be/repositories.ts';
import { isTrusted } from '#features/sourceControl/be/trust.ts';
import { shortened } from '#features/threads/one-line.ts';
import { providerOf } from './providers/index.ts';
import { needsWorktree, type SessionMakings } from './session-settings.ts';
import type { NamedByRepository, RepositoryRequest } from './types.ts';
import { untilStopped } from './until-stopped.ts';
import type { AgentSession } from '../entities.ts';

/** The most that is shown of what something runs, or is set to */
const LONGEST = 300;

/** Whether a session's agent may go by what a repository names. One that is to go without does so whatever its user trusts since */
const mayGoBy = ({ distrusts }: Pick<SessionMakings, 'distrusts'>, repository: string): boolean =>
  isTrusted(repository) && distrusts !== repository;

/** What its user is asked before a session's agent goes by what the repository names; nothing where there is nothing to ask */
export async function requestForTrust(session: AgentSession): Promise<RepositoryRequest | undefined> {
  const { repository, folder, isInRepository } = await placeOf(session);
  if (isTrusted(repository) || session.distrusts === repository) return undefined;
  const provider = providerOf(session.provider);
  const names = await provider.namedIn(session.cwd!);
  const makesWorktree = isInRepository && needsWorktree(session);
  if (names.length === 0 && !makesWorktree) return undefined;
  const all = [...names, ...(isInRepository ? await namedForGit(folder) : [])];
  return {
    kind: 'repository',
    repository,
    folder,
    isInRepository,
    names: all.map(({ what, value, file }) => ({
      what,
      value: shortened(redactSecretText(value), LONGEST),
      file: file.startsWith(folder + path.sep) ? path.relative(folder, file) : file,
    })),
    ...(makesWorktree && { makesWorktree }),
    without: `Without trust, ${provider.name} ${provider.doesWithout}, for the rest of this thread.`,
  };
}

/** Whether a session's agent may go by it, or would find nothing to go by. What a new worktree has is not known before it is there */
export async function trustsRepository(session: SessionMakings): Promise<boolean> {
  const { repository, isInRepository } = await placeOf(session);
  if (mayGoBy(session, repository)) return true;
  if (isInRepository && needsWorktree(session)) return false;
  return (await providerOf(session.provider).namedIn(session.cwd!)).length === 0;
}

/** The folders that are added to a session whose files alone its agent is to have, for it would go by more there, and may not */
export async function forFilesAlone(session: SessionMakings): Promise<string[]> {
  const { provider, addDirs = [] } = session;
  const { namedInAdded } = providerOf(provider);
  if (!namedInAdded) return [];
  const areFor = addDirs.map(async (folder) => {
    const { repository } = await placeOf({ cwd: folder });
    return !mayGoBy(session, repository) && (await namedInAdded(folder)).length > 0;
  });
  const isFor = await Promise.all(areFor);
  return addDirs.filter((_, index) => isFor[index]);
}

/**
 * Whose files a session's agent works in. A folder that is in no repository stands for itself. Rejects once the app is closing:
 * what the files name is asked of the agent, which may be started for it
 */
async function placeOf({ cwd }: Pick<SessionMakings, 'cwd'>): Promise<Pick<RepositoryRequest, 'repository' | 'folder' | 'isInRepository'>> {
  const stopped = untilStopped();
  const checkout = await checkoutOf(cwd!);
  const folder = checkout?.root ?? (await realPathOf(cwd!));
  stopped.throwIfAborted();
  return { repository: checkout?.repository ?? folder, folder, isInRepository: checkout !== undefined };
}

/** What Git runs there too, once the repository is trusted. Where it can't be asked, it runs nothing */
async function namedForGit(folder: string): Promise<NamedByRepository[]> {
  const trust = await withRepository(folder, (repository) => repository.readTrust()).catch(() => undefined);
  return (trust?.asks ?? []).map((ask) =>
    ask.kind === 'hook'
      ? { what: `Git hook ${ask.name}`, value: ask.file, file: ask.file }
      : { what: `Git setting ${ask.key}`, value: ask.value, file: ask.file },
  );
}
