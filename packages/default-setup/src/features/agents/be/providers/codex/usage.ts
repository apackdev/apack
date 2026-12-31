// What the models behind Codex's threads were used for. After each answer the app server says what its thread has used since
// it began, and it says that again where nothing more was: as it opens the thread, as it begins to shorten it, or once the
// plan's limit is reached. So what was used is what the thread has by now, less what it had before.
import type { TurnSink } from '../../provider.ts';
import type { ContextWindow } from '../../types.ts';
import type { CodexNotification, ThreadUsage, TokenCounts } from './protocol.ts';

const KINDS = ['input', 'output', 'cacheRead', 'reasoning'] as const;
type Kind = (typeof KINDS)[number];
type Tokens = Record<Kind, number>;

/** What was used for a thread since that was said last */
export interface Used {
  tokens: Tokens;
  /** How full the thread is by now, where the answer was its own and not that of an agent that Codex started for it */
  window?: ContextWindow;
}

export interface UsageReader {
  /** A thread is a copy of another, or of all up to a turn, whichever `of` names. Codex says of it only that it is one */
  copied(threadId: string, of: string): void;
  /** What a notification of a thread says was used, and by which: the thread whose turn that is work for */
  read(threadId: string, notification: CodexNotification): { by: string; used: Used } | undefined;
}

/**
 * Reads what one app server says. What an agent uses once the turn it works for is over counts for the next turn of the thread,
 * or for none where no other goes on yet
 */
export function createUsageReader(): UsageReader {
  /** What each thread has used, and what it had by the end of each of its turns, by the id of either */
  const counts = new Map<string, Tokens>();
  /** The thread that each turn going on is work for */
  const worksFor = new Map<string, string>();

  return {
    copied(threadId, of) {
      const used = counts.get(of);
      if (used) counts.set(threadId, used);
    },
    read(threadId, { method, params }) {
      switch (method) {
        case 'thread/started':
          if (!params.thread.forkedFromId) counts.set(params.thread.id, NOTHING);
          return;
        case 'turn/started': {
          const { id, rootTurnId } = params.turn;
          worksFor.set(id, worksFor.get(rootTurnId ?? id) ?? threadId);
          return;
        }
        case 'turn/completed': {
          const used = counts.get(threadId);
          if (used) counts.set(params.turn.id, used);
          worksFor.delete(params.turn.id);
          return;
        }
        case 'thread/tokenUsage/updated': {
          const { turnId, tokenUsage } = params;
          const now = tokensIn(tokenUsage.total);
          // Where it was not said what the thread had before, its last answer is the first to be counted
          const before = counts.get(threadId) ?? less(now, tokensIn(tokenUsage.last));
          counts.set(threadId, now);
          // It names a turn that is over as it says it again on opening the thread
          const by = worksFor.get(turnId);
          return by === undefined ? undefined : { by, used: { tokens: less(now, before), ...(by === threadId && windowOf(tokenUsage)) } };
        }
      }
    },
  };
}

/** Adds up what is used for a turn, and tells it that */
export function createTokenCounter(sink: Pick<TurnSink, 'usage'>): (used: Used) => void {
  let sum = NOTHING;
  return ({ tokens, window }) => {
    sum = byKind((kind) => sum[kind] + tokens[kind]);
    const { reasoning, ...rest } = sum;
    const isNone = KINDS.every((kind) => sum[kind] === 0);
    sink.usage({ ...(!isNone && { tokens: { ...rest, ...(reasoning > 0 && { reasoning }) } }), ...(window && { window }) });
  };
}

const byKind = (count: (kind: Kind) => number) => Object.fromEntries(KINDS.map((kind) => [kind, count(kind)])) as Tokens;

const NOTHING = byKind(() => 0);

const tokensIn = ({ inputTokens, cachedInputTokens, outputTokens, reasoningOutputTokens }: TokenCounts): Tokens => ({
  input: inputTokens - cachedInputTokens,
  output: outputTokens,
  cacheRead: cachedInputTokens,
  reasoning: reasoningOutputTokens,
});

/** Codex counts from nothing again once a thread no longer fits its model, so there may be less than before */
const less = (now: Tokens, before: Tokens): Tokens => byKind((kind) => Math.max(0, now[kind] - before[kind]));

/** The thread is as full as its last answer was long, with all that its model was told for it, or full once it no longer fits */
function windowOf({ total, last, modelContextWindow: max }: ThreadUsage): { window?: ContextWindow } {
  if (!max) return {};
  const tokens = total.inputTokens > 0 ? last.totalTokens : total.totalTokens;
  return { window: { tokens, max, percentage: Math.round((tokens / max) * 100) } };
}
