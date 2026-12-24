// A broker of a case's own, in this process: for what the real one can't be made to do, or does at no moment a case could
// wait for. It speaks through the codec of `@apackdev/terminal-view`, and answers what the case says.
import { hash } from 'node:crypto';
import * as net from 'node:net';
import {
  computeServerProof,
  decodeClientMsg,
  encodeBrokerFrame,
  FrameDecoder,
  MsgType,
  PROTOCOL_VERSION,
  randomNonce32,
  type BrokerMsg,
  type ClientMsg,
} from '@apackdev/terminal-view';

/** What a broker says to a message: the first answers it, and any others follow it as news of the stream */
export type Answer = (msg: ClientMsg) => BrokerMsg | readonly BrokerMsg[] | undefined;

export interface ScriptedBroker {
  /** The names of the messages it was sent, in order */
  readonly sent: ReadonlyArray<keyof typeof MsgType>;
  /** How many are connected to it */
  connections(): number;
  close(): Promise<void>;
}

const NAMES = new Map(Object.entries(MsgType).map(([name, type]) => [type as number, name as keyof typeof MsgType]));

export async function scriptedBroker(socket: string, answer: Answer): Promise<ScriptedBroker> {
  const sent: Array<keyof typeof MsgType> = [];
  const open = new Set<net.Socket>();
  const server = net.createServer((connection) => {
    open.add(connection);
    connection.on('close', () => open.delete(connection));
    connection.on('error', () => {});
    const decoder = new FrameDecoder();
    connection.on('data', (chunk) => {
      for (const frame of decoder.push(chunk)) {
        if (frame.kind === 'fin') continue;
        const { msgType, streamId, reqId } = frame.header;
        sent.push(NAMES.get(msgType)!);
        const msg = decodeClientMsg(msgType, frame.payload);
        const [answered, ...news] = [answer(msg) ?? []].flat();
        if (answered) connection.write(encodeBrokerFrame(streamId, reqId, answered));
        // What follows an attachment is said on the stream it opened
        for (const one of news) connection.write(encodeBrokerFrame(msg.kind === 'attach' ? msg.streamId : streamId, 0, one));
      }
    });
  });
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(socket, resolve));
  return {
    sent,
    connections: () => open.size,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        for (const connection of open) connection.destroy();
      }),
  };
}

/** The answer to a greeting, of a broker that asks for a proof or for none */
export const greeting = (authRequired: boolean, serverNonce: Uint8Array = randomNonce32()): BrokerMsg => ({
  kind: 'helloOk',
  protocolVersion: PROTOCOL_VERSION,
  authRequired,
  serverNonce,
  wordDelimiters: ' ',
  capabilities: 0,
});

/** What a broker that was started with `key` answers while it is greeted, and `then` what it answers after that */
export function proven(key: string, then: Answer): Answer {
  const secret = hash('sha256', key, 'buffer');
  const serverNonce = randomNonce32();
  let clientNonce = new Uint8Array();
  return (msg) => {
    if (msg.kind === 'authProof') return { kind: 'authOk', serverHmac: computeServerProof(secret, serverNonce, clientNonce) };
    if (msg.kind !== 'hello') return then(msg);
    clientNonce = Uint8Array.from(msg.clientNonce);
    return greeting(true, serverNonce);
  };
}
