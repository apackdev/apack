/**
 * Bytes both ways over a message port, between a window and the main process.
 *
 * **A port keeps what its other end has not read, in memory and without a limit.** So each end here says how many bytes
 * it has taken in, and the other stops sending while too many are unaccounted for. What the two say to each other is
 * the whole protocol: a `Uint8Array` is bytes, and a number is how many bytes its sender has taken in since it last
 * said.
 *
 * Both ends are this module, the window's in the preload and the main process's in its own bundle.
 */

/** What an end needs of a port. The main process's and a window's are two classes, which hear a message differently */
export interface BytePort {
  postMessage(message: unknown): void;
}

/** The most bytes an end has on their way before it waits to hear that some were taken in */
export const MOST_ON_THE_WAY = 1024 * 1024;

/** How many bytes an end takes in before it says so: few messages for a great deal, and none for what a person types */
const SAID_EVERY = MOST_ON_THE_WAY / 4;

export interface PortBytes {
  /** Sends `bytes`, or keeps them until there is room for them. Answers whether there is room for more */
  send(bytes: Uint8Array): boolean;
  /** Reads a message the port delivered */
  receive(message: unknown): void;
}

export interface PortBytesHandlers {
  /** Bytes the other end sent, in order. `taken` says they are off this end's hands, which makes room for more */
  bytes(bytes: Uint8Array, taken: () => void): void;
  /** There is room to send */
  room?(): void;
}

export function createPortBytes(port: BytePort, on: PortBytesHandlers): PortBytes {
  let onTheWay = 0;
  let taken = 0;
  const waiting: Uint8Array[] = [];
  const hasRoom = () => onTheWay < MOST_ON_THE_WAY;

  const post = (bytes: Uint8Array) => {
    onTheWay += bytes.length;
    // A message carries the whole buffer its view is over, and a small Node buffer is a view over a pool the whole
    // process writes in: what is sent is a buffer of these bytes and no others
    port.postMessage(bytes.length === bytes.buffer.byteLength ? bytes : new Uint8Array(bytes));
  };

  return {
    send(bytes) {
      if (bytes.length > 0) {
        if (hasRoom()) post(bytes);
        else waiting.push(bytes);
      }
      return hasRoom();
    },
    receive(message) {
      if (typeof message === 'number') {
        onTheWay -= message;
        while (waiting.length > 0 && hasRoom()) post(waiting.shift()!);
        if (hasRoom()) on.room?.();
      } else if (message instanceof Uint8Array) {
        on.bytes(message, () => {
          taken += message.length;
          if (taken < SAID_EVERY) return;
          port.postMessage(taken);
          taken = 0;
        });
      }
    },
  };
}
