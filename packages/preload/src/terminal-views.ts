import type { TerminalViewStream } from '@apackdev/sdk/fe';
import { createPortBytes } from './port-bytes.ts';

/**
 * A window's end of its connection to the terminal broker, over a port whose other end the main process joins to the
 * broker's socket (`packages/main/src/modules/terminal-views.ts`).
 *
 * The broker has answered the main process's greeting before the first byte arrives here, so everything on the stream
 * is the view protocol's, which is the page's to speak. The port closing is the connection's end, whoever ended it.
 */
export function createTerminalViewStream(port: MessagePort): TerminalViewStream {
  const data = new Set<(chunk: Uint8Array) => void>();
  const closed = new Set<() => void>();
  let over = false;

  const broker = createPortBytes(port, {
    bytes(chunk, taken) {
      // Before the page reads it: nothing more is delivered here until the page has
      taken();
      for (const listener of data) listener(chunk);
    },
  });
  const end = () => {
    if (over) return;
    over = true;
    port.close();
    for (const listener of closed) listener();
  };
  port.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (!over) broker.receive(event.data);
  });
  port.addEventListener('close', end);
  port.start();

  return {
    send(bytes) {
      if (!over) broker.send(bytes);
    },
    onData(listener) {
      data.add(listener);
      return () => {
        data.delete(listener);
      };
    },
    onClose(listener) {
      // Already over: said so on the next turn, as it would have been had the listener been there
      if (over) queueMicrotask(listener);
      else closed.add(listener);
      return () => {
        closed.delete(listener);
      };
    },
    close: end,
  };
}
