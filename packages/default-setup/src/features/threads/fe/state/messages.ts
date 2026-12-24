// The messages a window shows of a thread. A list of ids says which there are, and the row of each is a view of its
// own, so that a reply streaming into one message draws that one alone. The rows come on a slow clock and the text on a
// fast one: what streams in after a row was read is kept beside it, and spliced in where the message is shown.
import type { Read } from '@apackdev/state';
import type { ShownMessage, StoredBlock, StreamedText } from '../../be/types.ts';

export interface MessageStore {
  /** The messages there are, in the order they are shown */
  messageIds: string[];
  /** The row each one's view gave last. One that was not read yet has none */
  messageRows: Record<string, ShownMessage>;
  /** What streamed in since, by the id of the message, or of the block of one, whose text goes on with it */
  streamed: Record<string, Streamed>;
}

interface Streamed {
  messageId: string;
  /** Where in the whole text it starts */
  at: number;
  text: string;
}

export const noMessages: MessageStore = { messageIds: [], messageRows: {}, streamed: {} };

/** The store with just these messages in it, and what was known of them */
export function withMessages({ messageRows, streamed }: Read<MessageStore>, ids: readonly string[]): MessageStore {
  const listed = new Set(ids);
  return {
    messageIds: [...ids],
    messageRows: only(messageRows, (_row, id) => listed.has(id)),
    streamed: only(streamed, ({ messageId }) => listed.has(messageId)),
  };
}

/** What the view of a message gave: its row, or `null` once it is gone. What streamed in is dropped as the row has it */
export function withRow(
  { messageRows, streamed }: Read<MessageStore>,
  messageId: string,
  row: ShownMessage | null,
): Pick<MessageStore, 'messageRows' | 'streamed'> {
  const isMissing = ({ at, text }: Streamed, id: string) => row !== null && textOf(row, id).length < at + text.length;
  return {
    messageRows: row ? { ...messageRows, [messageId]: row } : only(messageRows, (_row, id) => id !== messageId),
    streamed: only(streamed, (each, id) => each.messageId !== messageId || isMissing(each, id)),
  };
}

/**
 * What streamed in. The last characters may come before the row that has them, and are shown until it does. A stream
 * that ends without any had its text replaced: with what, the row says.
 */
export function withText(
  { messageIds, streamed }: Read<MessageStore>,
  { messageId, blockId, at, text, done }: StreamedText,
): Pick<MessageStore, 'streamed'> {
  if (!messageIds.includes(messageId)) return { streamed };
  const id = blockId ?? messageId;
  const { [id]: held, ...others } = streamed;
  const goesOn = held !== undefined && held.at + held.text.length === at;
  if (done && !(goesOn && text)) return { streamed: others };
  return { streamed: { ...others, [id]: goesOn ? { ...held, text: held.text + text } : { messageId, at, text } } };
}

/** The messages as they are shown. One that nothing streams into is its row itself, so that it is not drawn again */
export function shownMessages({ messageIds, messageRows, streamed }: Read<MessageStore>): ShownMessage[] {
  const streaming = new Set(Object.values(streamed).map(({ messageId }) => messageId));
  return messageIds.flatMap((id) => {
    const row = messageRows[id];
    if (!row) return [];
    if (!streaming.has(id)) return [row];
    const blocks = row.blocks?.map((block) =>
      streamed[block.id] ? { ...block, props: { ...block.props, content: spliced(contentOf(block), streamed[block.id]) } } : block,
    );
    return [{ ...row, text: spliced(row.text, streamed[id]), ...(blocks && { blocks }) }];
  });
}

/**
 * The row's text as far as the stream starts, and what streamed in from there. A stream this window joined late starts
 * further on than the row goes, and then the row is all there is to show.
 */
function spliced(text: string, from: Streamed | undefined): string {
  return from && from.at <= text.length ? text.slice(0, from.at) + from.text : text;
}

/** The text of a message, or of the block of it with that id */
function textOf(row: ShownMessage, id: string): string {
  if (id === row.id) return row.text;
  const block = row.blocks?.find((each) => each.id === id);
  return block ? contentOf(block) : '';
}

const contentOf = ({ props }: StoredBlock): string => (typeof props.content === 'string' ? props.content : '');

const only = <T>(record: Readonly<Record<string, T>>, keep: (value: T, key: string) => boolean): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([key, value]) => keep(value, key)));
