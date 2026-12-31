// What an agent is set to in a thread: its own defaults, what the thread changed of them, and what holds for now.
import { isDeepStrictEqual } from 'node:util';
import type { BaseEntity } from '@apackdev/sdk/ears';
import type { AgentMode, AgentProvider } from './provider.ts';
import { providerOf } from './providers/index.ts';
import type { SessionChange } from './repository.ts';
import { settingsOf } from './settings-schema.ts';
import type { Grants } from './types.ts';
import type { AgentSession } from '../entities.ts';

/** A session, or what one is to have that is not made yet: a chat asks after some things before it has a thread */
export type SessionMakings = Omit<AgentSession, keyof BaseEntity | 'thread'>;

export function settingsNow(session: SessionMakings): Record<string, unknown> {
  const provider = providerOf(session.provider);
  return { ...settingsOf(provider.settings, session.settings), ...modeOfGoal(session)?.settings };
}

/** The mode of that id, where the agent has one */
export const modeCalled = ({ modes }: AgentProvider, id: string | undefined): AgentMode | undefined => modes.find((mode) => mode.id === id);

/** The mode a session is in for as long as it works towards its goal, whatever it is set to. An agent may need none for that */
export function modeOfGoal({ provider: id, goal }: SessionMakings): AgentMode | undefined {
  const provider = providerOf(id);
  return goal?.state === 'active' ? modeCalled(provider, provider.towardsGoal) : undefined;
}

/** The mode an agent is in that is set to `settings`: none where one of them was set by itself to what no mode has it at */
export const modeWith = ({ modes }: AgentProvider, settings: Record<string, unknown>): AgentMode | undefined =>
  modes.find((mode) => Object.entries(mode.settings).every(([name, value]) => isDeepStrictEqual(settings[name], value)));

/** The mode a session is in */
export const modeNow = (session: SessionMakings): AgentMode | undefined => modeWith(providerOf(session.provider), settingsNow(session));

/** The one it is set to be in, which it goes back to once it no longer works towards its goal */
export const modeOfItsOwn = ({ provider, settings }: SessionMakings): AgentMode | undefined => modeNow({ provider, settings });

/**
 * What a session has once `change` was made of its settings. One that is `null` goes back to the agent's default. What its last turn
 * ran on says nothing any more of what the next one does
 */
export function withSettings(
  session: SessionMakings,
  change: Record<string, unknown>,
): Pick<SessionChange, 'modeBefore' | 'effort' | 'fast'> & Pick<SessionMakings, 'settings'> {
  const changed = Object.entries({ ...session.settings, ...change }).filter(([, value]) => value !== null);
  const settings: Record<string, unknown> = Object.fromEntries(changed);
  const before = modeOfItsOwn(session);
  const plansNow = !before?.plans && modeOfItsOwn({ ...session, settings })?.plans;
  const isAnother = (name: string) => settings[name] !== session.settings[name];
  return {
    settings,
    ...(plansNow && { modeBefore: before?.id }),
    ...((isAnother('model') || isAnother('effort')) && { effort: undefined }),
    ...((isAnother('model') || isAnother('fast')) && { fast: undefined }),
  };
}

/** Whether its agent has a worktree to make, as it is set to work in one and is in none yet */
export const needsWorktree = (session: SessionMakings): boolean =>
  session.worktreeOf === undefined && settingsNow(session).worktree === true;

/** What a session's agent may do without asking once it is allowed `more` */
export const withGrants = ({ allowedTools = [], addDirs = [] }: AgentSession, more: Grants): Grants => ({
  allowedTools: [...new Set([...allowedTools, ...more.allowedTools])],
  addDirs: [...new Set([...addDirs, ...more.addDirs])],
});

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
