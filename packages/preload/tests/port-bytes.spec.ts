// The bytes between a window and the main process, end to end over a port that delivers when a case says so: how many
// may be on their way, what waits, and what a message carries.
import { describe, expect, it } from 'vitest';
import { createPortBytes, MOST_ON_THE_WAY } from '../src/port-bytes.ts';

const CHUNK = 64 * 1024;

/** Two ends of a port. What each posts waits until `deliver`, which hands it over as a port does: a clone, in order */
function joined() {
  const posted: { left: unknown[]; right: unknown[] } = { left: [], right: [] };
  const arrived: Uint8Array[] = [];
  /** What the right end was handed and has not said it took in */
  const untaken: (() => void)[] = [];
  let rooms = 0;
  const left = createPortBytes(
    { postMessage: (message) => posted.left.push(structuredClone(message)) },
    { bytes: () => {}, room: () => (rooms += 1) },
  );
  const right = createPortBytes(
    { postMessage: (message) => posted.right.push(structuredClone(message)) },
    {
      bytes(bytes, taken) {
        arrived.push(bytes);
        untaken.push(taken);
      },
    },
  );
  return {
    left,
    posted,
    arrived: () => Buffer.concat(arrived),
    rooms: () => rooms,
    /** Hands each end everything the other has posted, until neither has anything more to say */
    deliver() {
      while (posted.left.length > 0 || posted.right.length > 0) {
        for (const message of posted.left.splice(0)) right.receive(message);
        for (const message of posted.right.splice(0)) left.receive(message);
      }
    },
    takeIn() {
      for (const taken of untaken.splice(0)) taken();
    },
  };
}

/** `size` bytes in which each place holds its own number, so one lost, doubled or out of order shows */
const numbered = (size: number): Uint8Array => new Uint8Array(new Uint32Array(size / 4).map((_, index) => index).buffer);

describe('bytes over a port', () => {
  it('stops at the most that may be on the way, and goes on as they are taken in', () => {
    const { left, deliver, takeIn, arrived } = joined();
    const all = numbered(MOST_ON_THE_WAY * 3);
    let room = true;
    for (let from = 0; from < all.length; from += CHUNK) room = left.send(all.subarray(from, from + CHUNK));
    deliver();

    expect(room, 'the sender is told there is no room').toBe(false);
    expect(arrived().length).toBe(MOST_ON_THE_WAY);

    // Each round takes in what arrived, which lets that much more come
    for (let round = 0; round < 8; round++) {
      takeIn();
      deliver();
    }
    expect(arrived().equals(all), 'every byte arrived, once and in order').toBe(true);
  });

  it('says there is room once enough has been taken in, and not before', () => {
    const { left, deliver, takeIn, rooms } = joined();
    left.send(new Uint8Array(MOST_ON_THE_WAY));
    deliver();
    expect(rooms()).toBe(0);

    takeIn();
    deliver();
    expect(rooms()).toBe(1);
    expect(left.send(Uint8Array.of(1))).toBe(true);
  });

  it('carries a message larger than the most by itself, and what follows it', () => {
    const { left, deliver, takeIn, arrived } = joined();
    const pasted = numbered(MOST_ON_THE_WAY * 2);
    left.send(pasted);
    left.send(Uint8Array.of(9, 9, 9, 9));
    deliver();
    takeIn();
    deliver();

    expect(arrived().equals(Buffer.concat([pasted, Uint8Array.of(9, 9, 9, 9)]))).toBe(true);
  });

  /** Structured cloning copies the buffer a view is over, not the view: a pooled one is bytes of the whole process */
  it('sends the bytes of a view and none of the buffer around them', () => {
    const { left, posted } = joined();
    const pool = new Uint8Array(8192).fill(7);
    left.send(pool.subarray(100, 103));

    const [message] = posted.left as [Uint8Array];
    expect([...message]).toEqual([7, 7, 7]);
    expect(message.buffer.byteLength).toBe(3);
  });
});
