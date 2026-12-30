// A session as its provider is given it, for whatever is done with it there.
import { query } from '#generated/ears.ts';
import type { SessionInput } from './provider.ts';
import { sessionById } from './repository.ts';
import { settingsNow } from './session-settings.ts';
import { trustsRepository } from './trust.ts';
import { untilStopped } from './until-stopped.ts';
import type { AgentSession } from '../entities.ts';

/** All but what the agent calls it. It has to have a folder by now. Rejects once the app is closing */
export async function inputOf(session: AgentSession): Promise<Omit<SessionInput, 'ref'>> {
  const stopped = untilStopped();
  const { id, thread, cwd, addDirs = [], allowedTools = [] } = session;
  const instructions = query.ids(thread).ofType('Thread').first(['instructions'])?.instructions;
  const isTrusted = await trustsRepository(session);
  stopped.throwIfAborted();
  return {
    cwd: cwd!,
    trustsRepository: isTrusted,
    addDirs,
    allowedTools,
    ...(instructions && { instructions }),
    settings: () => {
      const now = sessionById(id) ?? session;
      return now.worktreeOf === undefined ? settingsNow(now) : { ...settingsNow(now), worktree: false };
    },
  };
}
