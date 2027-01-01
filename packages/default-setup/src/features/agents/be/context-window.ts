// How full a session is. The thread is told as it fills, once for each share it reaches; one that is new or was shortened
// starts again.
import { transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import * as chat from '#features/threads/be/services/chat.ts';
import { formatTokens } from '../words.ts';
import type { AgentProvider } from './provider.ts';
import { changeSession, sessionById } from './repository.ts';
import { inputOf } from './session-input.ts';
import type { ContextWindow } from './types.ts';

/** The shares it is told at, of 100 */
const TOLD_AT = [25, 50, 75, 90];

/** What was asked last of each session that is asked. What was asked before that may be answered after it */
const askedLast = new Map<IdOf, symbol>();

/**
 * How full a session is, which some agents say only when asked. `keep` is given it where it still is so: not where it was asked
 * again meanwhile, nor where another session has taken its place or is to, without a part of what was said
 */
export async function askWindow(
  id: IdOf,
  agent: AgentProvider,
  signal: AbortSignal,
  keep: (window: ContextWindow) => void,
): Promise<ContextWindow | undefined> {
  const session = sessionById(id);
  if (session?.ref === undefined) return undefined;
  const { ref, window: said } = session;
  if (!agent.readWindow) {
    if (said) keep(said);
    return said;
  }

  const question = Symbol();
  const isLast = () => askedLast.get(id) === question;
  askedLast.set(id, question);
  try {
    const window = await agent.readWindow({ ...(await inputOf(session)), ref }, signal);
    const now = sessionById(id);
    if (window && isLast() && now?.ref === ref && !now.cut) keep(window);
    return window;
  } finally {
    if (isLast()) askedLast.delete(id);
  }
}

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
    `Context window is ${percentage}% full (${formatTokens(tokens)} / ${formatTokens(max)} tokens).`,
    ...(reached >= 90 ? ['Type /compact to shorten the conversation, or start a new thread.'] : []),
  ].join(' ');
  const variant = reached >= 90 ? 'error' : reached >= 75 ? 'warning' : 'info';
  chat.sendSystemMessage({ threadId, text, blocks: [{ type: 'note', props: { label: 'Context window', content: text, variant } }] });
}
