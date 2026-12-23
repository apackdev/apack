// The reply of a turn as it is written: what the agent says, what it thinks and the tools it uses, in a message of the
// thread, or in several where the user is asked something in between.
//
// Two clocks. The windows are sent what is new as often as an eye can follow. The rows get it less often, as a piece of
// their own, so a long reply is never written again as it grows; what a crash loses is what came since the last piece. A
// change someone waits to see, such as a tool that starts, is written at once.
import { transact, type EARS } from '#generated/ears.ts';
import { repository } from '#generated/repository.ts';
import { chatService as chat } from '#features/threads/be/services/chat.ts';
import type { MessageEntity, ToolActivityEntry } from '#features/threads/be/types.ts';
import type { ToolUse, TurnEnd } from './provider.ts';
import { changeTurn } from './repository.ts';
import { closeRequest } from './requests.ts';
import type { Turn } from './types.ts';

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
  /** The user answered: a tool that waited for it runs */
  goOn(): void;
  /** Completes all of it, with why the turn failed where it did */
  end(how: TurnEnd): void;
  /** Links the last tools to what they changed */
  linkChanges(artifact: { artifactId: EARS.EntityId; label: string }): void;
  /** Writes nothing more: the message is being taken off the thread */
  drop(): void;
}

export function createReply(turn: Turn): Reply {
  /** The message being written, which is added once there is something to write in it */
  let message: MessageWriter | undefined;
  /** The tools of each message so far, the last message's last */
  const tools: ToolWriter[] = [];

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
        if (held.messageId !== message?.id) held.settle();
        return;
      }
      const { id: messageId, thinking } = current();
      thinking.close();
      if (tools.at(-1)?.messageId !== messageId) tools.push(createToolWriter(messageId, turn.plan === true));
      tools.at(-1)!.write(id, use);
    },
    pause() {
      message?.end();
      message = undefined;
      tools.at(-1)?.settle({ waiting: true });
    },
    goOn: () => tools.at(-1)?.settle(),
    end(how) {
      if (how.outcome === 'failed') say(`⚠️ ${how.error}`, 'error');
      message?.end();
      message = undefined;
      for (const each of tools) each.end(how.outcome);
    },
    linkChanges: (artifact) => tools.at(-1)?.link(artifact),
    drop: () => message?.drop(),
  };
}

/** How a tool went that the agent never said it of. `denied` is how the user cutting it short reads */
const UNFINISHED = { done: 'ok', stopped: 'denied', failed: 'error' } as const satisfies Record<TurnEnd['outcome'], ToolUse['status']>;

/** What an agent shortens its session to, which takes the place of what it sums up once it is whole */
export function createSummary({ id, thread }: Turn, agent: string): Reply {
  let summary = '';
  const nothing = () => {};
  return {
    say: (delta) => void (summary += delta),
    end(how) {
      if (how.outcome === 'failed') chat.sendSystemMessage({ threadId: thread, text: `⚠️ ${how.error}` });
      if (how.outcome !== 'done') return;
      if (summary.trim()) transact(() => repository.chatCommands.createMarkerMessage({ threadId: thread, text: summary, turn: id }));
      // It keeps to itself what it made of it, so what was said stays in sight
      else chat.sendSystemMessage({ threadId: thread, text: `${agent} compacted the conversation up to here.` });
    },
    think: nothing,
    use: nothing,
    pause: nothing,
    goOn: nothing,
    linkChanges: nothing,
    drop: nothing,
  };
}

/** Completes messages that nothing writes any more, and closes what they ask, in the unit of whoever calls it */
export function completeMessages(messages: readonly MessageEntity[], outcome: TurnEnd['outcome']): void {
  const { chatCommands } = repository;
  const unfinished = UNFINISHED[outcome];
  for (const { id: messageId, blocks = [] } of messages) {
    for (const { id: blockId, type, props } of blocks) {
      if (type === 'request' && !props.closed) closeRequest({ messageId, blockId });
      if (type === 'thinking' && props.state === 'streaming') {
        chatCommands.compactMessageBlock({ blockId });
        chatCommands.changeBlockProps({ blockId, props: { label: 'Thought', state: 'done' } });
      }
      if (type !== 'tool-activity') continue;
      const entries = props.entries as ToolActivityEntry[];
      const left = entries.filter(({ status }) => status === 'running');
      if (left.length === 0 && props.state !== 'streaming') continue;
      for (const entry of left) chatCommands.writeToolEntry({ blockId, entry: { ...entry, status: unfinished } });
      chatCommands.compactMessageBlock({ blockId });
      chatCommands.changeBlockProps({ blockId, props: { state: unfinished === 'error' ? 'error' : 'done' } });
    }
    chatCommands.foldMessageText({ messageId });
  }
}

/** Completes what a turn had written of its reply when it was cut short, in the unit of whoever calls it */
export function completeLeftReply(turn: Turn, how: TurnEnd): void {
  const { chatQueries, chatCommands } = repository;
  const messages = chatQueries.messagesOfTurn(turn.thread, turn.id);
  completeMessages(messages, how.outcome);
  if (how.outcome !== 'failed') return;
  const why = `⚠️ ${how.error}`;
  const last = messages.findLast(({ sender, autoHide }) => sender === 'assistant' && !autoHide);
  if (!last) return void addMessage(turn, why);
  const text = last.text + (last.text && paragraphAfter(last.text)) + why;
  chatCommands.updateMessageState({ messageId: last.id, updates: { text, responseTimestamp: Date.now() } });
}

function addMessage(turn: Turn, text: string): EARS.EntityId {
  return transact(() => {
    const { id } = repository.chatCommands.addMessage({ threadId: turn.thread, text, sender: 'assistant', turn: turn.id });
    changeTurn(turn.id, { reply: id });
    return id;
  });
}

type MessageWriter = ReturnType<typeof createMessageWriter>;
type ToolWriter = ReturnType<typeof createToolWriter>;

function createMessageWriter(id: EARS.EntityId) {
  const text = createGrowingText({
    feed: (at, more) => chat.streamMessageText({ messageId: id, at, text: more }),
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
      if (text.all) chat.streamMessageText({ messageId: id, ...tail, done: true });
    },
    drop() {
      text.stop();
      thinking.drop();
    },
  };
}

/** What the agent thought, in one block however many stretches it thought in: before it speaks, and between its tools */
function createThinkingWriter(messageId: EARS.EntityId) {
  let block: EARS.EntityId | undefined;
  /** When the stretch it is in began */
  let since: number | undefined;
  let thoughtFor = 0;
  /** The time the row's label says it took, once it says so */
  let saidFor: number | undefined;

  const text = createGrowingText({
    feed: (at, more) => block && chat.streamMessageBlockText({ messageId, blockId: block, at, text: more }),
    keep: (at, more) => block && chat.appendMessageBlockText(block, at, more),
  });

  /** Writes the block whole, which is for when it appears and when its label changes */
  const write = () => {
    const thinking = since !== undefined;
    if (!thinking) saidFor = thoughtFor;
    const label = thinking ? 'Thinking' : `Thought for ${formatDuration(thoughtFor)}`;
    const props = { content: text.all, label, state: thinking ? 'streaming' : 'done', defaultOpen: false };
    block = chat.updateMessageBlock(messageId, { type: 'thinking', props }, block);
    text.isWritten();
  };

  /** Ends the stretch it is in. The label says how long it took from the first one on, and all of it once it is over */
  const close = () => {
    if (since === undefined) return;
    thoughtFor += Date.now() - since;
    since = undefined;
    if (saidFor === undefined) write();
    else text.flush();
    if (block) chat.streamMessageBlockText({ messageId, blockId: block, at: text.all.length, text: '', done: true });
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
      if (saidFor !== undefined && saidFor !== thoughtFor) write();
    },
    drop: () => void text.stop(),
  };
}

/** The tools a message used, each a row while the turn goes on, and all of them in their block once it is over */
function createToolWriter(messageId: EARS.EntityId, planning: boolean) {
  const type = 'tool-activity';
  const props = { state: 'streaming', defaultOpen: false, ...(planning && { phase: 'plan' }) };
  const block = chat.updateMessageBlock(messageId, { type, props });
  const uses = new Map<string, { row?: EARS.EntityId; entry: ToolActivityEntry }>();

  const change = (more: Record<string, unknown>) =>
    block && transact(() => repository.chatCommands.changeBlockProps({ blockId: block, props: more }));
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
    /** Says how its tools stand, no more of them coming. One that waits for the user is not at work */
    settle({ waiting = false } = {}) {
      if (some('running') && !waiting) change({ state: 'streaming' });
      else change({ state: some('error') ? 'error' : 'done' });
    },
    end(outcome: TurnEnd['outcome']) {
      for (const [id, { entry }] of uses) if (entry.status === 'running') write(id, { status: UNFINISHED[outcome] });
      if (block) chat.compactMessageBlock(block);
      change({ state: outcome === 'failed' || some('error') ? 'error' : 'done' });
    },
    link: (artifactRef: { artifactId: EARS.EntityId; label: string }) => change({ artifactRef }),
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
function summaryOf(output: string | undefined): string | undefined {
  const line = output?.trim();
  if (!line) return undefined;
  return line.length > 120 ? `${line.slice(0, 117)}…` : line;
}

export function formatDuration(ms: number): string {
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}
