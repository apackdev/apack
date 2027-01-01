// What an agent is set to in a thread: its own defaults, what the thread changed of them, and what holds for now.
import type { BaseEntity } from '@apackdev/sdk/ears';
import { modeForPlans } from './defaults.ts';
import { modeCalled, modeWith, planningModeOf } from './modes.ts';
import type { AgentMode } from './provider.ts';
import { providerOf } from './providers/index.ts';
import type { SessionChange } from './repository.ts';
import { settingsOf } from './settings-schema.ts';
import type { Grants } from './types.ts';
import type { AgentSession } from '../entities.ts';

/** A session, or what one is to have that is not made yet: a chat asks after some things before it has a thread */
export type SessionMakings = Omit<AgentSession, keyof BaseEntity | 'thread'>;

export const settingsNow = (session: SessionMakings): Record<string, unknown> =>
  settingsOf(providerOf(session.provider).settings, changed(session.settings, changeForGoal(session)));

/** What a thread has changed once it made `change` as well. A setting that is `null` goes back to the agent's default */
const changed = (settings: Record<string, unknown>, change: Record<string, unknown> = {}): Record<string, unknown> =>
  Object.fromEntries(Object.entries({ ...settings, ...change }).filter(([, value]) => value !== null));

/**
 * What a session has changed for as long as it works towards its goal, whatever it is set to. Its agent may need a mode for that. One
 * that needs none doesn't plan then, for nobody is there to approve a plan in turn after turn. But the turn in which the goal is set
 * ends as it began where that plans: what it plans is not carried out before its user has seen it
 */
function changeForGoal(session: SessionMakings): Record<string, unknown> | undefined {
  const { goal } = session;
  if (goal?.state !== 'active') return undefined;
  const plans = modeOfItsOwn(session)?.plans !== undefined;
  if (plans && goal.turns === 0) return undefined;
  const provider = providerOf(session.provider);
  return modeCalled(provider, provider.towardsGoal)?.settings ?? (plans ? afterPlanning(session) : undefined);
}

/** Whether what it is in is for its goal to say, and no choice changes it until that is done */
export const isHeldByGoal = (session: SessionMakings): boolean =>
  session.goal?.state === 'active' && (providerOf(session.provider).towardsGoal !== undefined || changeForGoal(session) !== undefined);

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
): Pick<SessionChange, 'beforePlanning' | 'effort' | 'fast'> & Pick<SessionMakings, 'settings'> {
  const settings = changed(session.settings, change);
  const planning = modeOfItsOwn({ ...session, settings });
  const plansNow = planning?.plans && !modeOfItsOwn(session)?.plans;
  const isAnother = (name: string) => settings[name] !== session.settings[name];
  return {
    settings,
    ...(plansNow && {
      beforePlanning: Object.fromEntries(Object.keys(planning.settings).map((name) => [name, session.settings[name] ?? null])),
    }),
    ...((isAnother('model') || isAnother('effort')) && { effort: undefined }),
    ...((isAnother('model') || isAnother('fast')) && { fast: undefined }),
  };
}

/**
 * What of a session's settings is changed once its plan is approved, where nobody says how that is carried out: they are again what
 * they were before it planned. One that planned from its start carries its plan out as new threads work
 */
export function afterPlanning(session: SessionMakings): Record<string, unknown> {
  if (!modeOfItsOwn(session)?.plans) return {};
  return session.beforePlanning ?? modeForPlans(providerOf(session.provider)).settings;
}

/** The mode it is in then: none where it was set to what no mode has */
export const modeAfterPlanning = (session: SessionMakings): AgentMode | undefined =>
  modeOfItsOwn({ ...session, settings: changed(session.settings, afterPlanning(session)) });

/** What has a session plan that was put in another mode while its plan waited: that one is for once a plan is approved */
export const backToPlanning = (session: SessionMakings): Record<string, unknown> =>
  isHeldByGoal(session) || modeOfItsOwn(session)?.plans ? {} : { ...planningModeOf(providerOf(session.provider))?.settings };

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
