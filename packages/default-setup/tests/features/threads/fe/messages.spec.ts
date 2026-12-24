// The messages a window shows of a thread, of each of which two things tell it: the view of its row, now and then, and
// what streams into its text, or into that of one of its blocks, as it comes.
import { describe, expect, it } from 'vitest';
import type { IdOf } from '@apackdev/sdk/define';
import type { ShownMessage, StreamedText } from '#features/threads/be/types.ts';
import { noMessages, shownMessages, withMessages, withRow, withText, type MessageStore } from '#features/threads/fe/state/messages.ts';

const message = (id: string, text: string, thought?: string) =>
  ({
    id,
    text,
    sender: 'assistant',
    timestamp: 0,
    ...(thought !== undefined && {
      blocks: [
        { id: `${id}-tools`, type: 'tool-activity', props: { state: 'done' } },
        { id: `${id}-thought`, type: 'thinking', props: { content: thought, label: 'Thinking' } },
      ],
    }),
  }) as unknown as ShownMessage;

/** A window that shows these messages, and is told more of them */
function windowWith(...rows: ShownMessage[]) {
  let store: MessageStore = withMessages(
    noMessages,
    rows.map(({ id }) => id),
  );
  const change = (changed: Partial<MessageStore>) => {
    store = { ...store, ...changed };
  };
  const window = {
    reads: (id: string, row: ShownMessage | null) => change(withRow(store, id, row)),
    lists: (...ids: string[]) => change(withMessages(store, ids)),
    hears: (messageId: IdOf, at: number, text: string, more: Partial<StreamedText> = {}) =>
      change(withText(store, { messageId, at, text, ...more })),
    shown: () => shownMessages(store),
    texts: () => shownMessages(store).map(({ text }) => text),
    thought: () => shownMessages(store)[0].blocks?.[1].props,
  };
  for (const row of rows) window.reads(row.id, row);
  return window;
}

describe('a message', () => {
  it('is shown once its row was read, in the place it is listed, and is that row while nothing streams into it', () => {
    const [one, two] = [message('m-1', 'one'), message('m-2', 'two')];
    const window = windowWith(one, two);
    window.lists('m-2', 'm-3', 'm-1');
    expect(window.shown()).toEqual([two, one]);
    window.hears('m-2', 3, ' more');
    expect(window.shown()[1], 'and is not drawn again for what streams into another').toBe(one);
  });

  it('is shown no more once it is gone, or is listed no more, with what streamed into it', () => {
    const window = windowWith(message('m-1', 'one'), message('m-2', 'two'));
    window.hears('m-1', 3, ' more');
    window.hears('m-2', 3, ' more');
    window.reads('m-1', null);
    expect(window.texts()).toEqual(['two more']);
    window.lists('m-1');
    window.lists('m-1', 'm-2');
    window.reads('m-2', message('m-2', 'two'));
    expect(window.texts()).toEqual(['two']);
  });
});

describe('what streams into a message', () => {
  it('goes on with its text as it comes, whatever the row has of it by then', () => {
    const window = windowWith(message('m-1', 'Hello'));
    window.hears('m-1', 5, ', wo');
    expect(window.texts()).toEqual(['Hello, wo']);
    window.hears('m-1', 9, 'rld');
    expect(window.texts()).toEqual(['Hello, world']);
    window.reads('m-1', message('m-1', 'Hello, wor'));
    expect(window.texts()).toEqual(['Hello, world']);
    window.reads('m-1', message('m-1', 'Hello, world'));
    window.hears('m-1', 12, '!');
    expect(window.texts()).toEqual(['Hello, world!']);
  });

  it('is not joined to a row that it starts further on than, as in a window that opened meanwhile', () => {
    const window = windowWith(message('m-1', 'Hello'));
    window.hears('m-1', 12, ' How are');
    expect(window.texts()).toEqual(['Hello']);
    window.reads('m-1', message('m-1', 'Hello, world'));
    expect(window.texts()).toEqual(['Hello, world How are']);
  });

  it('starts anew where some of it was missed', () => {
    const window = windowWith(message('m-1', 'Hello'));
    window.hears('m-1', 5, ', wo');
    window.hears('m-1', 12, ' How are you?');
    expect(window.texts()).toEqual(['Hello']);
  });

  it('is shown to its last characters, which come before the row has them', () => {
    const window = windowWith(message('m-1', 'Hello'));
    window.hears('m-1', 5, ', wo');
    window.hears('m-1', 9, 'rld', { done: true });
    expect(window.texts()).toEqual(['Hello, world']);
  });

  it('is dropped where it ends without any, for the text was replaced then', () => {
    const window = windowWith(message('m-1', ''));
    window.hears('m-1', 0, 'Half of it');
    window.hears('m-1', 10, '', { done: true });
    window.reads('m-1', message('m-1', 'No'));
    expect(window.texts()).toEqual(['No']);
  });

  it('is of no message that is not listed', () => {
    const window = windowWith(message('m-1', 'one'));
    window.hears('m-2', 0, 'two');
    window.lists('m-1', 'm-2');
    window.reads('m-2', message('m-2', ''));
    expect(window.texts()).toEqual(['one', '']);
  });
});

describe('what streams into a block of a message', () => {
  it('goes on with that block alone, which is as its row has it otherwise', () => {
    const row = message('m-1', 'one', 'Think');
    const window = windowWith(row);
    window.hears('m-1', 5, 'ing on', { blockId: 'm-1-thought' });
    expect(window.thought()).toEqual({ content: 'Thinking on', label: 'Thinking' });
    expect(window.texts()).toEqual(['one']);
    expect(window.shown()[0].blocks![0]).toBe(row.blocks![0]);
  });

  it('is shown once the row has the block', () => {
    const window = windowWith(message('m-1', ''));
    window.hears('m-1', 0, 'Think', { blockId: 'm-1-thought' });
    expect(window.shown()[0].blocks).toBeUndefined();
    window.reads('m-1', message('m-1', '', ''));
    expect(window.thought()).toMatchObject({ content: 'Think' });
  });
});
