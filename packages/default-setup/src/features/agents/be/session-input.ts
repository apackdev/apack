// A session as its provider is given it, for whatever is done with it there.
import { query } from '#generated/ears.ts';
import { cliService } from '#features/code/be/services/cli.ts';
import type { SessionFolder, SessionInput } from './provider.ts';
import { sessionById } from './repository.ts';
import { settingsNow, type SessionMakings } from './session-settings.ts';
import { forFilesAlone, trustsRepository } from './trust.ts';
import { untilStopped } from './until-stopped.ts';
import type { AgentSession } from '../entities.ts';

/** All but what the agent calls it. It has to have a folder by now. Rejects once the app is closing */
export async function inputOf(session: AgentSession): Promise<Omit<SessionInput, 'ref'>> {
  const stopped = untilStopped();
  const { id, thread, cwd, addDirs = [], allowedTools = [] } = session;
  const instructions = query.ids(thread).ofType('Thread').first(['instructions'])?.instructions;
  const [isTrusted, filesAlone] = await Promise.all([trustsRepository(session), forFilesAlone(session)]);
  stopped.throwIfAborted();
  return {
    cwd: cwd!,
    trustsRepository: isTrusted,
    addDirs,
    filesAlone,
    allowedTools,
    ...(instructions && { instructions }),
    settings: () => {
      const now = sessionById(id) ?? session;
      return now.worktreeOf === undefined ? settingsNow(now) : { ...settingsNow(now), worktree: false };
    },
  };
}

/** Where a session works, or would if it took a turn now */
export const folderOf = ({ cwd, asksFolder }: Pick<SessionMakings, 'cwd' | 'asksFolder'>): string | undefined =>
  cwd ?? (asksFolder ? undefined : cliService.workingFolder());

/** The same with what its agent may take from it, for a question about what that has there. Rejects once the app is closing */
export async function sessionFolderOf(session: SessionMakings): Promise<SessionFolder | undefined> {
  const stopped = untilStopped();
  const cwd = folderOf(session);
  if (!cwd) return undefined;
  const [isTrusted, filesAlone] = await Promise.all([trustsRepository({ ...session, cwd }), forFilesAlone(session)]);
  stopped.throwIfAborted();
  return { cwd, trustsRepository: isTrusted, addDirs: session.addDirs ?? [], filesAlone };
}
