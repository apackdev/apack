// What an agent is set to in a thread: its own defaults, what the thread changed of them, and what holds for now.
import { isDeepStrictEqual } from 'node:util';
import { EARS, query } from '#generated/ears.ts';
import type { SessionInput } from './provider.ts';
import { providerOf } from './providers/index.ts';
import { sessionById, type SessionChange } from './repository.ts';
import { settingsOf } from './settings-schema.ts';
import type { AgentSession } from './types.ts';

export function settingsNow({ provider: id, settings, worktreeOf, goal }: AgentSession): Record<string, unknown> {
  const provider = providerOf(id);
  return {
    ...settingsOf(provider.settings, settings),
    // It is in the worktree it was to make
    ...(worktreeOf !== undefined && { worktree: false }),
    ...(goal?.state === 'active' && provider.towardsGoal),
  };
}

/** A session as its provider is given it, but for what the agent calls it. It has to have a folder by now */
export function inputOf(session: AgentSession): Omit<SessionInput, 'ref'> {
  const { id, thread, cwd, addDirs = [] } = session;
  const instructions = query.ids(thread).ofType(EARS.Entity.Thread).pickOne(['instructions'])?.instructions;
  return {
    cwd: cwd!,
    addDirs,
    ...(instructions && { instructions }),
    settings: () => settingsNow(sessionById(id) ?? session),
  };
}

/** Whether what it is set to has it ask for no permission */
export function asksNothing(session: AgentSession): boolean {
  const now = settingsNow(session);
  return Object.entries(providerOf(session.provider).bypass).every(([setting, value]) => isDeepStrictEqual(now[setting], value));
}

/**
 * Has a session leave its worktree, or go into one, where that was changed since its last turn. An agent finds a session
 * by the folder it is in, so it starts one there, and is told what was said
 */
export function movedByWorktree({ provider, settings, ref, worktreeOf }: AgentSession): SessionChange {
  const inOne = settingsOf(providerOf(provider).settings, settings).worktree === true;
  if (!inOne && worktreeOf !== undefined) return { cwd: worktreeOf, worktreeOf: undefined, ref: undefined };
  return inOne && worktreeOf === undefined && ref !== undefined ? { ref: undefined } : {};
}
