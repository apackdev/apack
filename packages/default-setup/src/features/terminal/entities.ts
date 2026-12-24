import { bool, entity, number, optional, type RowOf, text } from '@apackdev/sdk/define';

export const Terminal = entity({
  title: text(),
  customTitle: optional(text()),
  /**
   * **No pid, and `session` is not one.** After a restart a stored pid may name a process that the OS has
   * since given to something else, and whoever ends a terminal by it ends that one.
   *
   * A session's id is the opposite kind of name: it is given once, whichever broker is running, so a stale one names
   * nothing rather than something else, and offering it costs one question. What is forbidden here is a persisted
   * handle that can be *mistaken* for a live one, not a persisted name.
   */
  shell: text(),
  cwd: text(),
  /**
   * The session this terminal's shell is running in, while one is.
   *
   * **What makes a shell survivable rather than merely surviving.** Sessions outlive the API on purpose, so that
   * restarting it does not take a user's shells down. One that can't name them again leaves them running and
   * unreachable, and starts a fresh shell beside each. Its id is all it needs to take one up.
   *
   * Absent for a row written before its session started, and stale after a full app restart, which ends every session
   * that was not kept: so it is offered to the broker rather than trusted (see `shell`).
   */
  session: optional(text()),
  /** Whether that session is recorded, which its broker doesn't say of one that is taken up again */
  recorded: optional(bool()),
  /**
   * Where the terminal runs when it is not this machine: the id of one of the code settings'
   * `terminalTargets`. A name, as `session` is: a target that has since been removed from the settings
   * names nothing, and the terminal is then one that cannot be brought back.
   */
  target: optional(text()),
  /**
   * How far into what its programs say they are doing the person has looked: the session the mark is for,
   * and the count the latest record had when they looked (`ProgramStatusRecord.changed`). A record of that
   * session past the count is one they have not seen. A mark for a session the terminal no longer has says
   * nothing, since a count starts again with each session.
   */
  statusSeenSession: optional(text()),
  statusSeenChanged: optional(number()),
});
export type Terminal = RowOf<typeof Terminal>;
