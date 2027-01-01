// Where a thread's session works: its folder, those that it may use beside that, and what it goes without there. A session has that of
// its own once it took a turn or was given a folder. Until then it is to work where its thread does by then, however long before that
// something was chosen for it.
import type { IdOf } from '@apackdev/sdk/define';
import { latestTurnOf, sessionById, sessionsOf } from './repository.ts';
import type { SessionMakings } from './session-settings.ts';
import type { AgentSession } from '../entities.ts';

type PlaceOfWork = Pick<SessionMakings, 'cwd' | 'asksFolder' | 'distrusts' | 'addDirs'>;

/** Where a session of a thread works, or would if it took a turn now. Without one, where that of another agent would */
export function placeOfWork(thread: IdOf, session?: SessionMakings): PlaceOfWork {
  const { cwd, asksFolder, distrusts, addDirs } = session ?? {};
  const there = cwd === undefined ? sessionThatWorks(thread) : undefined;
  if (!there) return { cwd, asksFolder, distrusts, addDirs };
  // What its user said of this one alone goes before what they said of the other
  return { cwd: there.cwd, asksFolder: there.asksFolder, distrusts: distrusts ?? there.distrusts, addDirs: addDirs ?? there.addDirs };
}

/** A session with the place that it works in */
export function sessionInPlace(id: IdOf): AgentSession {
  const session = sessionById(id)!;
  return { ...session, ...placeOfWork(session.thread, session) };
}

/** The one that took a thread's last turn. Before there is any, one that was given a folder, or else is to ask its user for it */
function sessionThatWorks(thread: IdOf): AgentSession | undefined {
  const last = latestTurnOf(thread);
  if (last) return sessionById(last.session);
  const sessions = sessionsOf(thread);
  return sessions.find(({ cwd }) => cwd !== undefined) ?? sessions.find(({ asksFolder }) => asksFolder);
}
