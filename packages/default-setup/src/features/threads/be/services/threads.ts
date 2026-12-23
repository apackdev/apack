/**
 * Threads Service
 *
 * Thread-level state writes for actions and systems. A window sees each through the threads views.
 */

import { transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';

import { threadCommands } from '../repository/index.ts';

/**
 * Update a thread's chatState.
 *
 * This is the canonical service-level write for chatState. The DSL helper
 * `updateChatState()` in thread-context.ts handles the thread context side,
 * then delegates here for the thread write.
 */
export function updateChatState(threadId: IdOf, chatState: string): void {
  try {
    transact(() => threadCommands.update(threadId, { chatState }));
  } catch {
    /* thread may have been deleted */
  }
}

/** `services.threads`: thread-level state writes */
export const threadsService = {
  updateChatState,
};
