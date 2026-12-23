import { entity, number, optional, type RowOf, text } from '@apackdev/sdk/define';

export const Terminal = entity({
  title: text(),
  customTitle: optional(text()),
  /**
   * **No pid, and `session` is not one.** A row used to carry the process id its session had, and
   * `restoreAll` reached for it on the next boot — checking whether that process was alive and killing it
   * and its group, which is F7, and which could name a process the OS had since given to something else.
   *
   * A broker session id is the opposite kind of name. The broker owns that namespace and never reissues an
   * id, so a stale one names nothing rather than something else: offering it costs one request refused with
   * `NO_SUCH_SESSION`, where offering a stale pid cost a stranger's process its life. What is forbidden here
   * is a persisted handle that can be *mistaken* for a live one, not a persisted name.
   *
   * The live descriptor still carries a pid, because the renderer tells a new shell from the previous one by
   * it; that is a diagnostic, not a handle.
   */
  shell: text(),
  cwd: text(),
  cols: number(),
  rows: number(),
  /**
   * The broker session this terminal's shell is running in, while one is.
   *
   * **What makes a shell survivable rather than merely surviving.** Sessions outlive the API on purpose, so
   * that restarting it does not take a user's shells down — but a restarted API that cannot name them again
   * leaves them running and unreachable, and spawns a fresh shell beside each. The id is the only thing it
   * needs: the broker's feed is one slot, so output for a session already arrives on whatever connection
   * greeted last.
   *
   * Absent for a row written before its session started, and stale after a full app restart, which ends
   * every session — so it is offered to the broker rather than trusted (see `shell`).
   */
  session: optional(text()),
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
