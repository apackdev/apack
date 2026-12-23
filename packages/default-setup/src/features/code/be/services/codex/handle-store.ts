import type { CodexTurnHandle } from './types.ts';
import { createTurnSlots } from '#features/agents/be/turn-slots.ts';

/** The threads with a Codex turn. Every turn runs in the one app server, and is ended by interrupting it there */
const slots = createTurnSlots<CodexTurnHandle>((handle) => {
  void handle.abort()?.catch?.(() => {});
});
export const { claimTurn, hasTurn, holdsTurn, storeHandle, getHandle, releaseTurn, endTurn } = slots;

/**
 * Holds no turn any longer: for the pack's backend stopping. Nothing is interrupted here, since every Codex turn
 * runs in the one app server, and stopping that (`stopCodex`) is the end of all of them.
 */
export function forgetAllTurns(): void {
  slots.takeAll();
}
