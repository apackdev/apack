// How full a session is. The thread is told as it fills, once for each share it reaches; one that is new or was shortened
// starts again.
import { transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import * as chat from '#features/threads/be/services/chat.ts';
import { changeSession, sessionById } from './repository.ts';
import type { ContextWindow } from './types.ts';

/** The shares it is told at, of 100 */
const TOLD_AT = [25, 50, 75, 90];

/** Keeps how full a session is, as its agent said, and tells the thread where that is news */
export function noteWindow(id: IdOf, window: ContextWindow): void {
  transact(() => {
    const session = sessionById(id);
    if (!session) return;
    const reached = TOLD_AT.findLast((share) => window.percentage >= share) ?? 0;
    changeSession(id, { window, alertedAt: reached });
    if (reached > (session.alertedAt ?? 0)) tellOf(session.thread, window, reached);
  });
}

function tellOf(threadId: IdOf, { percentage, tokens, max }: ContextWindow, reached: number): void {
  const text = [
    `Context window is ${percentage}% full (${inShort(tokens)} / ${inShort(max)} tokens).`,
    ...(reached >= 90 ? ['Type /compact to shorten the conversation, or start a new thread.'] : []),
  ].join(' ');
  const variant = reached >= 90 ? 'error' : reached >= 75 ? 'warning' : 'info';
  chat.sendSystemMessage({ threadId, text, blocks: [{ type: 'note', props: { label: 'Context window', content: text, variant } }] });
}

function inShort(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  return count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count);
}
