import type { MessagePortMain } from 'electron';
import { connectTerminalView, type TerminalViewConnection, type TerminalViewWindow } from '@apackdev/host/services';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { createPortBytes } from '@app/preload/port-bytes';
import { onPort } from '../ipc.ts';

/**
 * Joins a window's port to a terminal broker, which `connect` reaches, for as long as both are there.
 *
 * **The broker's connection is here because a sandboxed window can open none.** Who answers on it and what the window may
 * say on it are the host's to decide (`connectTerminalView`); this process passes on what each side sends, no faster than
 * the other takes it in (`port-bytes.ts`, `@app/preload`).
 */
export async function joinTerminalBroker(
  port: MessagePortMain,
  connect: (window: TerminalViewWindow) => Promise<TerminalViewConnection>,
): Promise<void> {
  let broker: TerminalViewConnection | undefined;
  let isOver = false;
  // It ends with either: the port closes when its page goes, whether that was closed, left, reloaded or crashed
  const end = () => {
    isOver = true;
    broker?.close();
    port.close();
  };
  const window = createPortBytes(port, {
    bytes: (bytes, taken) => broker?.send(bytes, taken),
    room: () => broker?.resume(),
  });
  port.on('close', end);
  try {
    broker = await connect({
      bytes(bytes) {
        if (!window.send(bytes)) broker?.pause();
      },
      closed: end,
    });
  } catch (error) {
    console.warn(`[terminal] A window has no terminal broker to draw from: ${errorMessage(error)}`);
    return end();
  }
  if (isOver) return broker.close();
  // Read from here on: what the window has said meanwhile waits in the port
  port.on('message', ({ data }) => window.receive(data));
  port.start();
}

/** Connects a window to a terminal broker when it asks, over the port it asks with */
export function connectTerminalViews(): void {
  // A target is the key of one of this app's own sockets, which the host checks it is
  onPort('terminal:views', (_window, port, target) => joinTerminalBroker(port, (window) => connectTerminalView(target, window)));
}
