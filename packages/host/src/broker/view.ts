// A window's connection to a terminal broker, as the process that joins the two holds it.
//
// **A window may look at a session and type at it, and do nothing else.** One protocol serves that and starting, ending
// and listing sessions, so what a window sends is read here, message by message: what a view sends goes on to the broker,
// and anything else ends the connection. And a window never learns the broker's key: this process proves itself to the
// broker and has the broker prove itself, and only then answers the window's greeting in the broker's place.
import {
  decodeClientMsg,
  encodeBrokerFrame,
  encodeFin,
  encodeFrame,
  FrameDecoder,
  MsgType,
  PROTOCOL_VERSION,
  randomNonce32,
  SubFlags,
  type DecodedFrame,
} from '@apackdev/terminal-view';
import { createLogger } from '@apackdev/sdk/events';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { findBroker, type BrokerAddress } from './connection.ts';

const logger = createLogger('broker');

/** All that `TerminalView`, and what it draws from, asks of a session */
const A_VIEW_SENDS: ReadonlySet<number> = new Set([
  MsgType.ATTACH,
  MsgType.DETACH,
  MsgType.FRAME_ACK,
  MsgType.VIEWPORT_HINT,
  MsgType.KEY,
  MsgType.TEXT,
  MsgType.POINTER,
  MsgType.FOCUS,
  MsgType.PASTE,
  MsgType.FETCH_ROWS,
  MsgType.WORD_AT,
  MsgType.LINE_AT,
  MsgType.TEXT_OF,
  MsgType.TEXT_OF_RECT,
  MsgType.SET_SEARCH,
  MsgType.COMMANDS,
  MsgType.COMMAND_OUTPUT,
  MsgType.IMAGES,
  MsgType.GET_IMAGE_BLOB,
]);

/** What a view attaches for. The other flags take a session's raw bytes, and can stop its program from writing */
const A_VIEW_ATTACHES_FOR = SubFlags.VIEW | SubFlags.EVENTS;

function isFromAView({ header, payload }: Extract<DecodedFrame, { kind: 'frame' }>): boolean {
  if (!A_VIEW_SENDS.has(header.msgType)) return false;
  if (header.msgType !== MsgType.ATTACH) return true;
  const attach = decodeClientMsg(header.msgType, payload);
  return attach.kind === 'attach' && (attach.flags & ~A_VIEW_ATTACHES_FOR) === 0;
}

/** The window's end of a connection */
export interface TerminalViewWindow {
  /** What the broker sent */
  bytes(bytes: Uint8Array): void;
  /** The connection is over */
  closed(): void;
}

/** The broker's end of a window's connection */
export interface TerminalViewConnection {
  /** Passes on what the window sent, and says once the broker's socket has `taken` it */
  send(bytes: Uint8Array, taken: () => void): void;
  /** Leaves what the broker sends with the broker, until `resume` */
  pause(): void;
  resume(): void;
  close(): void;
}

/** Joins a window to the broker at `address`, which has to be there: what a window draws is running already */
export async function connectView(address: BrokerAddress, window: TerminalViewWindow): Promise<TerminalViewConnection> {
  const found = await findBroker(address);
  if (!found) throw new Error(`No terminal broker answers at ${address.socket}`);
  const { client, socket } = found;
  const { wordDelimiters, capabilities } = client;
  const sent = new FrameDecoder();
  let greeted = false;

  // The window is the broker's client from here on. A broker says nothing unasked before that, so nothing is lost
  socket.removeAllListeners('data');
  socket.on('data', (bytes) => window.bytes(bytes));
  socket.once('close', () => window.closed());

  const refuse = (why: string) => {
    logger.warn(`A window's connection to the terminal broker was closed: ${why}`);
    socket.destroy();
  };
  return {
    send(bytes, taken) {
      const passed: Uint8Array[] = [];
      try {
        for (const frame of sent.push(bytes)) {
          if (frame.kind === 'fin') passed.push(encodeFin());
          else if (!greeted && frame.header.msgType === MsgType.HELLO) {
            greeted = true;
            window.bytes(
              encodeBrokerFrame(frame.header.streamId, frame.header.reqId, {
                kind: 'helloOk',
                protocolVersion: PROTOCOL_VERSION,
                authRequired: false,
                serverNonce: randomNonce32(),
                wordDelimiters,
                capabilities,
              }),
            );
          } else if (greeted && isFromAView(frame)) {
            const { streamId, msgType, reqId } = frame.header;
            passed.push(encodeFrame(streamId, msgType, reqId, frame.payload));
          } else return refuse(`it sent message ${frame.header.msgType}, which no view does`);
        }
      } catch (error) {
        return refuse(errorMessage(error));
      }
      // A message can come in pieces, and one that isn't whole has nothing to pass on yet
      if (passed.length === 0) taken();
      else socket.write(Buffer.concat(passed), () => taken());
    },
    pause: () => void socket.pause(),
    resume: () => void socket.resume(),
    close: () => void socket.destroySoon(),
  };
}
