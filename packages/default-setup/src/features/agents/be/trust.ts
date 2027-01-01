// Whether an agent may go by what the repository it works in names: programs that run as it starts, and settings that could do
// harm. Its user says so once for a repository, and Git goes by the same word (`sourceControl/be/trust.ts`). Until then a turn
// asks before it starts, and whatever is done with a session outside a turn goes without. Nobody is asked about a folder that
// is added to a session: it was added for its files, and until it is trusted the agent has those alone.
import { REDACTED } from '@apackdev/sdk/utils/pure';
import { realPathOf } from '#features/code/be/utils/real-path.ts';
import { checkoutOf } from '#features/sourceControl/be/checkout.ts';
import { withRepository } from '#features/sourceControl/be/repositories.ts';
import { isTrusted } from '#features/sourceControl/be/trust.ts';
import { asWritten } from './named.ts';
import type { SessionInput } from './provider.ts';
import { providerOf } from './providers/index.ts';
import { needsWorktree, type SessionMakings } from './session-settings.ts';
import type { NamedByRepository, RepositoryRequest } from './types.ts';
import { untilStopped } from './until-stopped.ts';
import type { AgentSession } from '../entities.ts';

/** The most that is kept in the thread of what one thing runs, or is set to: all of it, but for what nobody would read down */
const LONGEST = 10_000;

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
  const namesOfGit = await namedForGit(folder);
  return {
    kind: 'repository',
    repository,
    folder,
    isInRepository,
    names: [...names, ...(namesOfGit ?? [])].map(shown),
    ...(!namesOfGit && { gitUnseen: true }),
    ...(makesWorktree && { makesWorktree }),
    without: `Without trust, ${provider.name} ${provider.doesWithout}, for the rest of this thread.`,
  };
}

/** What is named as it is asked about, which says itself what of it can't be seen there */
function shown({ value, note, ...named }: NamedByRepository): NamedByRepository {
  const notes = [
    note,
    value.includes(REDACTED) && "What looks like a key isn't shown.",
    value.length > LONGEST && `The file has ${(value.length - LONGEST).toLocaleString('en')} more characters of this.`,
  ].filter(Boolean);
  return { ...named, value: value.slice(0, LONGEST), ...(notes.length > 0 && { note: notes.join(' ') }) };
}

/** Whether a session's agent may go by it, or would find nothing to go by. What a new worktree has is not known before it is there */
export async function trustIn(session: SessionMakings): Promise<Pick<SessionInput, 'trustsRepository' | 'trustsChanges'>> {
  const { repository, isInRepository } = await placeOf(session);
  if (mayGoBy(session, repository)) return { trustsRepository: true, trustsChanges: true };
  if (isInRepository && needsWorktree(session)) return { trustsRepository: false, trustsChanges: false };
  const names = await providerOf(session.provider).namedIn(session.cwd!);
  return { trustsRepository: names.length === 0, trustsChanges: false };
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

/**
 * What Git runs there too, once the repository is trusted. Nothing where it couldn't say: there is no Git, or it takes the folder
 * for none of its repositories, or for one of somebody else's. It may later, so this isn't for a folder in a repository alone
 */
async function namedForGit(folder: string): Promise<NamedByRepository[] | undefined> {
  const trust = await withRepository(folder, (repository) => repository.readTrust()).catch(() => undefined);
  if (trust?.repository === undefined) return undefined;
  return trust.asks.map((ask) =>
    ask.kind === 'hook'
      ? { what: `Git hook ${ask.name}`, value: ask.file, file: ask.file }
      : { what: `Git setting ${ask.key}`, value: asWritten(ask.value), file: ask.file },
  );
}
