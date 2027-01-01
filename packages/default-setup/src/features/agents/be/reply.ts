// The reply of a turn as it is written: what the agent says, what it thinks and the tools it uses, in a message of the
// thread, or in several where the user is asked something in between.
//
// Two clocks. The windows are sent what is new as often as an eye can follow. The rows get it less often, as a piece of
// their own, so a long reply is never written again as it grows; what a crash loses is what came since the last piece. A
// change someone waits to see, such as a tool that starts, is written at once.
import { transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { chatCommands, chatQueries } from '#features/threads/be/repository/index.ts';
import * as chat from '#features/threads/be/services/chat.ts';
import type { ToolActivityEntry } from '#features/threads/be/types.ts';
import { shortened } from '#features/threads/one-line.ts';
import type { Message } from '#features/threads/entities.ts';
import type { ToolUse, TurnEnd } from './provider.ts';
import { changeTurn } from './repository.ts';
import { closeRequest, saysNo } from './requests.ts';
import type { AgentRequest, RequestAnswer } from './types.ts';
import type { Turn } from '../entities.ts';

/** Twelve times a second, past which no one can tell it from continuous */
const FEED_MS = 80;
const ROW_MS = 250;

export interface Reply {
  /** Each `part` is a paragraph of its own */
  say(delta: string, part: string): void;
  think(delta: string, part: string): void;
  /** A tool: all of it when it starts, then what is new, which goes to the message it started in */
  use(id: string, use: Partial<ToolUse>): void;
  /** Completes the message, for the user is asked something: what comes after goes in one below */
  pause(): void;
  /** Nothing is asked any more: a tool that waited for the answer runs */
  goOn(): void;
  /** Completes all of it, with why the turn failed where it did */
  end(how: TurnEnd): void;
  /** Links the last tools to what they changed */
  linkChanges(artifact: { artifactId: IdOf; label: string }): void;
  /** Writes nothing more: the message is being taken off the thread */
  drop(): void;
}

/** `plans` says whether its agent does as it uses a tool, which the header of its tools says */
export function createReply(turn: Turn, plans: () => boolean): Reply {
  /** The message being written, which is added once there is something to write in it */
  let message: MessageWriter | undefined;
  /** The tools of each message so far, the last message's last */
  const tools: ToolWriter[] = [];
  /** Whether the user is asked something */
  let waits = false;

  const current = () => (message ??= createMessageWriter(addMessage(turn, '')));
  const say = (delta: string, part: string) => {
    const { text, thinking } = current();
    thinking.close();
    text.push(delta, part);
  };

  return {
    say,
    think: (delta, part) => current().thinking.push(delta, part),
    use(id, use) {
      const held = tools.find((each) => each.has(id));
      if (held) {
        held.write(id, use);
        // One the user was asked about, whose message was complete by then
        if (held.messageId !== message?.id) held.settle(waits);
        return;
      }
      const { id: messageId, thinking } = current();
      thinking.close();
      if (tools.at(-1)?.messageId !== messageId) tools.push(createToolWriter(messageId, plans()));
      tools.at(-1)!.write(id, use);
    },
    pause() {
      message?.end();
      message = undefined;
      waits = true;
      tools.at(-1)?.settle(waits);
    },
    goOn() {
      waits = false;
      tools.at(-1)?.settle(waits);
    },
    end(how) {
      if (how.outcome === 'failed') say(`⚠️ ${how.error}`, 'error');
      message?.end();
      message = undefined;
      const denied = how.outcome === 'stopped' ? deniedIn(chatQueries.messagesOfTurn(turn.thread, turn.id)) : undefined;
      for (const each of tools) each.end(how.outcome, denied);
    },
    linkChanges: (artifact) => tools.at(-1)?.link(artifact),
    drop: () => message?.drop(),
  };
}

/** How a tool went that the agent never said it of */
const UNFINISHED = { done: 'ok', stopped: 'stopped', failed: 'error' } as const satisfies Record<TurnEnd['outcome'], ToolUse['status']>;

/**
 * The uses of tools that the user did not allow, by what the agent calls each. That ends the turn, so the agent is not told of it
 * and has no word on them
 */
function deniedIn(messages: readonly Message[]): ReadonlySet<string> {
  const asked = messages.flatMap(({ blocks = [] }) => blocks.filter(({ type }) => type === 'request'));
  return new Set(
    asked.flatMap(({ props }) => {
      const request = props.request as AgentRequest;
      const answer = props.answer as RequestAnswer | undefined;
      return request.kind === 'permission' && request.toolUse && answer && saysNo(request, answer) ? [request.toolUse] : [];
    }),
  );
}

/** Completes messages that nothing writes any more, and closes what they ask, in the unit of whoever calls it */
export function completeMessages(messages: readonly Message[], outcome: TurnEnd['outcome']): void {
  const unfinished = UNFINISHED[outcome];
  const denied = deniedIn(messages);
  for (const { id: messageId, blocks = [] } of messages) {
    for (const { id: blockId, type, props } of blocks) {
      if (type === 'request' && !props.closed) closeRequest({ messageId, blockId });
      if (type === 'thinking' && props.state === 'streaming') {
        chatCommands.compactMessageBlock({ blockId });
        chatCommands.changeBlockProps({ blockId, props: { state: 'done' } });
      }
      if (type !== 'tool-activity') continue;
      const entries = props.entries as ToolActivityEntry[];
      const left = entries.filter(({ status }) => status === 'running');
      if (left.length === 0 && props.state !== 'streaming') continue;
      for (const entry of left) {
        chatCommands.writeToolEntry({ blockId, entry: { ...entry, status: denied.has(entry.id) ? 'denied' : unfinished } });
      }
      chatCommands.compactMessageBlock({ blockId });
      chatCommands.changeBlockProps({ blockId, props: { state: unfinished === 'error' ? 'error' : 'done' } });
    }
    chatCommands.foldMessageText({ messageId });
  }
}

/** Completes what a turn had written of its reply when it was cut short, in the unit of whoever calls it */
export function completeLeftReply(turn: Turn, how: TurnEnd): void {
  const messages = chatQueries.messagesOfTurn(turn.thread, turn.id);
  completeMessages(messages, how.outcome);
  if (how.outcome !== 'failed') return;
  const why = `⚠️ ${how.error}`;
  // A summary is no reply, and nothing was written of it
  if (turn.compacts) return void chat.sendSystemMessage({ threadId: turn.thread, text: why });
  const last = messages.findLast(({ sender, autoHide }) => sender === 'assistant' && !autoHide);
  if (!last) return void addMessage(turn, why);
  const text = last.text + (last.text && paragraphAfter(last.text)) + why;
  chatCommands.updateMessageState({ messageId: last.id, updates: { text, responseTimestamp: Date.now() } });
}

function addMessage(turn: Turn, text: string): IdOf {
  return transact(() => {
    const { id } = chatCommands.addMessage({ threadId: turn.thread, text, sender: 'assistant', turn: turn.id });
    changeTurn(turn.id, { reply: id });
    return id;
  });
}

type MessageWriter = ReturnType<typeof createMessageWriter>;
type ToolWriter = ReturnType<typeof createToolWriter>;

function createMessageWriter(id: IdOf) {
  const text = createGrowingText({
    feed: (at, more) => chat.streamText({ messageId: id, at, text: more }),
    keep: (at, more) => chat.appendMessageText(id, at, more),
  });
  const thinking = createThinkingWriter(id);
  return {
    id,
    text,
    thinking,
    end() {
      thinking.end();
      const tail = text.stop();
      // The row first: a window lets go of what it was sent once it hears that it is done, and falls back to the row
      chat.updateMessageState(id, { text: text.all, responseTimestamp: Date.now() });
      if (text.all) chat.streamText({ messageId: id, ...tail, done: true });
    },
    drop() {
      text.stop();
      thinking.drop();
    },
  };
}

/** What the agent thought, in one block however many stretches it thought in: before it speaks, and between its tools */
function createThinkingWriter(messageId: IdOf) {
  let block: IdOf | undefined;
  /** When the stretch it is in began */
  let since: number | undefined;
  let durationMs = 0;
  /** How long it took as the row has it, once it has that */
  let keptMs: number | undefined;

  const text = createGrowingText({
    feed: (at, more) => block && chat.streamText({ messageId, blockId: block, at, text: more }),
    keep: (at, more) => block && chat.appendMessageBlockText(block, at, more),
  });

  /** Writes the block whole, which is for when it appears and when it says something else of itself */
  const write = () => {
    const isThinking = since !== undefined;
    if (!isThinking) keptMs = durationMs;
    const stands = isThinking ? { state: 'streaming' } : { state: 'done', durationMs };
    const props = { content: text.all, ...stands, defaultOpen: false };
    block = chat.updateMessageBlock(messageId, { type: 'thinking', props }, block);
    text.isWritten();
  };

  /** Ends the stretch it is in. The block says how long the first one took, and how long all of them did once it is over */
  const close = () => {
    if (since === undefined) return;
    durationMs += Date.now() - since;
    since = undefined;
    if (keptMs === undefined) write();
    else text.flush();
    if (block) chat.streamText({ messageId, blockId: block, at: text.all.length, text: '', done: true });
  };

  return {
    push(delta: string, part: string) {
      since ??= Date.now();
      text.push(delta, part);
      if (!block) write();
    },
    close,
    end() {
      close();
      text.stop();
      if (keptMs !== undefined && keptMs !== durationMs) write();
    },
    drop: () => void text.stop(),
  };
}

/** The tools a message used, each a row while the turn goes on, and all of them in their block once it is over */
function createToolWriter(messageId: IdOf, isPlanning: boolean) {
  const type = 'tool-activity';
  const props = { state: 'streaming', defaultOpen: false, ...(isPlanning && { isPlanning }) };
  const block = chat.updateMessageBlock(messageId, { type, props });
  const uses = new Map<string, { row?: IdOf; entry: ToolActivityEntry }>();

  const change = (more: Record<string, unknown>) => block && transact(() => chatCommands.changeBlockProps({ blockId: block, props: more }));
  const some = (status: ToolUse['status']) => [...uses.values()].some(({ entry }) => entry.status === status);

  const write = (id: string, use: Partial<ToolUse>) => {
    const { row, entry: held } = uses.get(id) ?? {};
    const details = { ...held?.details, ...use.details };
    const entry: ToolActivityEntry = { tool: '', summary: '', status: 'running', ...held, ...use, id, details };
    entry.outputSummary ??= summaryOf(details.error ?? details.output);
    uses.set(id, { entry, row: block && chat.updateMessageToolEntry(block, entry, row) });
  };

  return {
    messageId,
    write,
    has: (id: string) => uses.has(id),
    /** Says how its tools stand, no more of them coming: one that isn't over is at work, or `waits` for the user */
    settle(waits: boolean) {
      if (some('running')) change({ state: waits ? 'waiting' : 'streaming' });
      else change({ state: some('error') ? 'error' : 'done' });
    },
    end(outcome: TurnEnd['outcome'], denied?: ReadonlySet<string>) {
      for (const [id, { entry }] of uses) {
        if (entry.status === 'running') write(id, { status: denied?.has(id) ? 'denied' : UNFINISHED[outcome] });
      }
      if (block) chat.compactMessageBlock(block);
      change({ state: outcome === 'failed' || some('error') ? 'error' : 'done' });
    },
    link: (artifactRef: { artifactId: IdOf; label: string }) => change({ artifactRef }),
  };
}

/** Text that grows a few characters at a time: sent to the windows on one clock, and kept on the other */
function createGrowingText({ feed, keep }: { feed: (at: number, more: string) => void; keep: (at: number, more: string) => void }) {
  let text = '';
  let part = '';
  /** How much of it the windows were sent, and when; and how much the row has */
  let fed = 0;
  let fedAt = 0;
  let kept = 0;
  let feeding: ReturnType<typeof setTimeout> | undefined;
  let keeping: ReturnType<typeof setTimeout> | undefined;

  const feedNow = () => {
    clearTimeout(feeding);
    feeding = undefined;
    if (fed === text.length) return;
    feed(fed, text.slice(fed));
    fed = text.length;
    fedAt = Date.now();
  };
  const keepNow = () => {
    clearTimeout(keeping);
    keeping = undefined;
    if (kept === text.length) return;
    keep(kept, text.slice(kept));
    kept = text.length;
  };

  return {
    get all() {
      return text;
    },
    push(delta: string, of: string) {
      if (part !== of && text) text += paragraphAfter(text);
      part = of;
      text += delta;
      feeding ??= setTimeout(feedNow, Math.max(0, fedAt + FEED_MS - Date.now()));
      keeping ??= setTimeout(keepNow, ROW_MS);
    },
    /** Everything is where it goes, for a caller that wrote the row whole */
    isWritten() {
      fed = kept = text.length;
    },
    flush() {
      feedNow();
      keepNow();
    },
    /** Stops both clocks, and answers what the windows were not sent */
    stop() {
      clearTimeout(feeding);
      clearTimeout(keeping);
      return { at: fed, text: text.slice(fed) };
    },
  };
}

function paragraphAfter(text: string): string {
  if (text.endsWith('\n\n')) return '';
  return text.endsWith('\n') ? '\n' : '\n\n';
}

/** The start of what a tool gave, in a line */
const summaryOf = (output = ''): string | undefined => shortened(output.trim(), 120) || undefined;
