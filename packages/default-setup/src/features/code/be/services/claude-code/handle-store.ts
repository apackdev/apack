import type { QueryHandle } from './query.ts';
import { createTurnSlots } from '#features/agents/be/turn-slots.ts';

/** The threads with a Claude turn. Each turn's handle is a `claude` process of its own */
const slots = createTurnSlots<QueryHandle>((handle) => handle.kill());
export const { claimTurn, hasTurn, holdsTurn, storeHandle, getHandle, releaseTurn, endTurn } = slots;

/**
 * Ends every turn under way and holds none of them: for the pack's backend stopping, after which nothing here
 * would end them. Each is a `claude` process of its own, alive until its turn is over.
 *
 * **Let go of as well as ended.** A turn's consumer reads whether it still holds its thread's slot to tell why
 * its stream ended, and one that no longer does winds its message up and touches nothing else. Left holding the
 * slot, it would record a turn the app itself ended as a session that failed.
 */
export function endAllTurns(): void {
  for (const handle of slots.takeAll()) {
    try {
      handle.kill();
    } catch {
      /* already gone */
    }
  }
}
