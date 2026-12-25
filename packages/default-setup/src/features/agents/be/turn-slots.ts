/**
 * Which threads have an agent turn, for one agent: the one answer to "is a turn running here?".
 *
 * A turn holds its thread's slot from before anything of it exists (its folder is still being read, its process still
 * being started) to when its last word is written, so whoever asks in between is told there is one. The slots are this
 * process's memory, as the processes behind them are its children: after a restart no thread has a turn, whatever its
 * row still says.
 *
 * A slot is held by its claim rather than by its thread's id, so a turn that was ended, and whose thread has another
 * by now, can tell that it is no longer the one (`holdsTurn`) and leaves the thread alone.
 */

/** A turn's hold on its thread, from `claimTurn` until the turn releases it or is ended */
export interface TurnClaim {
  readonly threadId: string;
}

export interface TurnSlots<Handle> {
  /** Takes the thread's slot for a new turn; nothing when the thread has a turn, starting or running */
  claimTurn(threadId: string): TurnClaim | undefined;
  /** Whether the thread has a turn, starting or running */
  hasTurn(threadId: string): boolean;
  /** Whether this turn is still its thread's: false once it was released or ended */
  holdsTurn(claim: TurnClaim): boolean;
  /**
   * Keeps what the turn's process is reached through, once it runs. A turn that was ended while it was starting has
   * no slot to keep it in: its handle is ended too, and the answer is false
   */
  storeHandle(claim: TurnClaim, handle: Handle): boolean;
  /** The handle of the thread's turn; nothing while the turn is starting, or when there is none */
  getHandle(threadId: string): Handle | undefined;
  /** Gives the thread back, the turn being over. Does nothing for a turn that no longer has it */
  releaseTurn(claim: TurnClaim): void;
  /** Ends the thread's turn, starting or running, and gives the thread back */
  endTurn(threadId: string): void;
  /** Gives every thread back, and the handles that were held */
  takeAll(): Handle[];
}

export function createTurnSlots<Handle>(end: (handle: Handle) => void): TurnSlots<Handle> {
  const slots = new Map<string, { claim: TurnClaim; handle?: Handle }>();
  const heldBy = (claim: TurnClaim) => {
    const slot = slots.get(claim.threadId);
    return slot?.claim === claim ? slot : undefined;
  };
  const tryEnd = (handle: Handle) => {
    try {
      end(handle);
    } catch {
      /* already gone */
    }
  };
  return {
    claimTurn(threadId) {
      if (slots.has(threadId)) return undefined;
      const claim: TurnClaim = { threadId };
      slots.set(threadId, { claim });
      return claim;
    },
    hasTurn: (threadId) => slots.has(threadId),
    holdsTurn: (claim) => heldBy(claim) !== undefined,
    storeHandle(claim, handle) {
      const slot = heldBy(claim);
      if (!slot) {
        tryEnd(handle);
        return false;
      }
      slot.handle = handle;
      return true;
    },
    getHandle: (threadId) => slots.get(threadId)?.handle,
    releaseTurn(claim) {
      if (heldBy(claim)) slots.delete(claim.threadId);
    },
    endTurn(threadId) {
      const slot = slots.get(threadId);
      if (!slot) return;
      // Given back first: the turn's own consumer hears its process end, and reads that it was ended rather than failed
      slots.delete(threadId);
      if (slot.handle !== undefined) tryEnd(slot.handle);
    },
    takeAll() {
      const handles = [...slots.values()].flatMap(({ handle }) => (handle === undefined ? [] : [handle]));
      slots.clear();
      return handles;
    },
  };
}
