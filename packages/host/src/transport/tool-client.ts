// A tool's connection to the app running on this machine: the CLI's, a pack watcher's, a drive session's. It is served
// what a window is, over the local tool socket (`tool-socket.ts`), once it has said the app's token.
import * as net from 'node:net';
import { dial, join, stream, type Port } from '@apackdev/link';
import { _askOver, type Message } from '@apackdev/sdk/events';
import { answerWhileWorking, processWork } from '@apackdev/sdk/progress';
import { clientEnd, type ClientConnection } from './client-end.ts';
import { SIGN_IN } from './sign-in.ts';
import { inspectApiRuntimeFile, runtimeFilePath } from './tool-socket.ts';

/** The running app a tool connects to: found by its directory, or what its `api-runtime.json` says */
export type ToolAddress = { appDir: string } | { socket: string; token: string; pid?: number };

/** An app that couldn't be asked, or an ask that has no answer. `kind` is `disconnected` when the app has gone */
export class ToolAskError extends Error {
  readonly kind: string;

  constructor(kind: string, message: string) {
    super(message);
    this.name = 'ToolAskError';
    this.kind = kind;
  }
}

export interface ToolClient extends ClientConnection, AsyncDisposable {
  /**
   * Asks a feature by name and resolves with its answer, however long the app works on it. Throws a `ToolAskError` when
   * the app refused or failed it, or has gone
   */
  ask<Answer = unknown>(to: string, name: string, args: object): Promise<Answer>;
  /** The app's end of the connection: what it can be told, asked and followed for */
  readonly port: Port;
  close(): Promise<void>;
}

function findSocket(address: ToolAddress): Exclude<ToolAddress, { appDir: string }> {
  if ('socket' in address) return address;
  const found = inspectApiRuntimeFile(address.appDir);
  if (found.status !== 'live') throw new Error(`No app is running in ${runtimeFilePath(address.appDir)} (${found.status})`);
  const { pid, socket, token } = found.record;
  if (!socket || !token) throw new Error(`The app running as pid ${pid} opens no tool socket`);
  return { socket, token, pid };
}

/** Connects to a running app and signs in */
export async function connectToolClient(address: ToolAddress): Promise<ToolClient> {
  const { socket: path, token, pid } = findSocket(address);
  const socket = net.connect(path);
  await new Promise<void>((resolve, reject) => {
    socket.once('error', reject);
    socket.once('connect', () => {
      socket.off('error', reject);
      resolve();
    });
  });
  const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()));

  const link = dial(stream(socket));
  const listeners = new Set<(event: Message['event']) => void>();
  const port = join(
    link,
    clientEnd((_to, event) => {
      for (const listener of listeners) listener(event as Message['event']);
    }),
  );

  const ask = async <Answer>(to: string, name: string, args: object, how?: { private: true }): Promise<Answer> => {
    const asked = _askOver(port, to, name, args, {}, how);
    // An app whose process is stuck still takes what it is sent
    const outcome = await (pid === undefined
      ? asked
      : answerWhileWorking(asked, { work: processWork(pid), what: `The running app, asked ${name},` }));
    if (!outcome.ok) throw new ToolAskError(outcome.failure.kind, outcome.failure.message);
    return outcome.value as Answer;
  };
  const close = async () => {
    link.close('ended');
    socket.destroySoon();
    await closed;
  };

  try {
    await ask('host/bus', SIGN_IN, { token }, { private: true });
  } catch (error) {
    await close();
    throw error;
  }
  return {
    ask: (to, name, args) => ask(to, name, args),
    port,
    hear: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    close,
    [Symbol.asyncDispose]: close,
  };
}
