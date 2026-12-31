// What an agent is set to in a thread: its own defaults, what the thread changed of them, and what holds for now.
import { isDeepStrictEqual } from 'node:util';
import type { BaseEntity } from '@apackdev/sdk/ears';
import { providerOf } from './providers/index.ts';
import type { SessionChange } from './repository.ts';
import { settingsOf } from './settings-schema.ts';
import type { Grants } from './types.ts';
import type { AgentSession } from '../entities.ts';

/** A session, or what one is to have that is not made yet: a chat asks after some things before it has a thread */
export type SessionMakings = Omit<AgentSession, keyof BaseEntity | 'thread'>;

export function settingsNow({ provider: id, settings, goal }: SessionMakings): Record<string, unknown> {
  const provider = providerOf(id);
  return { ...settingsOf(provider.settings, settings), ...(goal?.state === 'active' && provider.towardsGoal) };
}

/** Whether its agent has a worktree to make, as it is set to work in one and is in none yet */
export const needsWorktree = (session: SessionMakings): boolean =>
  session.worktreeOf === undefined && settingsNow(session).worktree === true;

/** What a session's agent may do without asking once it is allowed `more` */
export const withGrants = ({ allowedTools = [], addDirs = [] }: AgentSession, more: Grants): Grants => ({
  allowedTools: [...new Set([...allowedTools, ...more.allowedTools])],
  addDirs: [...new Set([...addDirs, ...more.addDirs])],
});

/** Whether it is set to ask for as little as its agent can */
export function asksLeast(session: AgentSession): boolean {
  const now = settingsNow(session);
  return Object.entries(providerOf(session.provider).bypass).every(([setting, value]) => isDeepStrictEqual(now[setting], value));
}

/**
 * Has a session leave its worktree, or go into one, where that was changed since its last turn. An agent finds a session
 * by the folder it is in, so it starts one there, and is told what was said
 */
export function movedByWorktree(session: AgentSession): SessionChange {
  const { ref, worktreeOf } = session;
  if (needsWorktree(session)) return ref === undefined ? {} : { ref: undefined };
  if (worktreeOf === undefined || settingsNow(session).worktree === true) return {};
  return { cwd: worktreeOf, worktreeOf: undefined, ref: undefined };
}
