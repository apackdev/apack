import { connect } from 'node:net';
import { ipcMain, type MessagePortMain } from 'electron';
import { terminalViewEndpoint } from '@apackdev/host/services';
import { createPortBytes } from '@app/preload/port-bytes';
import { appWindowOf } from '../app-window.ts';

/** The longest answer to the greeting a broker is given to send before the connection is taken to be something else */
const GREETING_BYTES = 4096;

/**
 * Whether what a broker answered the greeting with is something to draw from. One that refuses answers `failed`.
 *
 * **And one that cannot prove it is the app's own is not drawn from or typed at.** Its address is a name, and on
 * Windows another account can hold that name; the greeting asked a question only the app's own broker can answer, and
 * `proof` is what the answer has to be. Null where nothing was asked, which is a target's broker, on another machine.
 */
function isOurBroker(answer: string, proof: string | null): boolean {
  let said: { kind?: unknown; proof?: unknown } | null;
  try {
    said = JSON.parse(answer) as typeof said;
  } catch {
    return false;
  }
  return said?.kind === 'hello' && (proof === null || said.proof === proof);
}

/**
 * Joins a window's port to the terminal broker's socket, for as long as both are there.
 *
 * **The socket is here because a sandboxed window can open none.** What crosses is the broker's view protocol, which
 * is the page's to speak and is not read here: this process greets the broker, checks who answered, and from the next
 * byte on passes on what each side sends, no faster than the other takes it in (`port-bytes.ts`, `@app/preload`).
 *
 * What the window sends before the broker has answered is held: a broker reading the greeting reads lines, and the
 * page's first message is not one.
 */
export function joinTerminalBroker(port: MessagePortMain, endpoint: ReturnType<typeof terminalViewEndpoint>): void {
  const socket = connect(endpoint.socket);
  const early: { bytes: Uint8Array; taken: () => void }[] = [];
  let greeted = false;
  let answer = Buffer.alloc(0);

  // The window's connection ends with either: its port closes when its page goes, whether it was closed, left, reloaded
  // or crashed, and the socket when the broker does or refuses
  const end = () => {
    socket.destroy();
    port.close();
  };
  const window = createPortBytes(port, {
    bytes(bytes, taken) {
      if (greeted) socket.write(bytes, taken);
      else early.push({ bytes, taken });
    },
    room: () => socket.resume(),
  });
  const show = (bytes: Uint8Array) => {
    if (!window.send(bytes)) socket.pause();
  };

  port.on('message', ({ data }) => window.receive(data));
  port.on('close', end);
  port.start();

  socket.once('connect', () => socket.write(endpoint.greeting));
  socket.on('error', end);
  socket.on('close', end);
  socket.on('data', (chunk) => {
    if (greeted) return show(chunk);
    answer = Buffer.concat([answer, chunk]);
    const line = answer.indexOf('\n');
    if (line === -1) {
      if (answer.length > GREETING_BYTES) end();
      return;
    }
    if (!isOurBroker(answer.toString('utf8', 0, line), endpoint.proof)) return end();
    greeted = true;
    for (const { bytes, taken } of early.splice(0)) socket.write(bytes, taken);
    show(answer.subarray(line + 1));
  });
}

/** Connects a window to the terminal broker when it asks, over the port it asks with */
export function connectTerminalViews(): void {
  ipcMain.on('terminal:views', (event, target?: unknown) => {
    const [port] = event.ports;
    if (!port) return;
    if (!appWindowOf(event)) {
      console.warn('[terminal] refused a connection to the broker asked for by something other than an app window');
      return port.close();
    }
    try {
      // A target is the key of one of this app's own sockets, which the host checks it is
      joinTerminalBroker(port, terminalViewEndpoint(typeof target === 'string' ? target : undefined));
    } catch (error) {
      console.warn('[terminal] no broker for a window to draw from', error);
      port.close();
    }
  });
}
