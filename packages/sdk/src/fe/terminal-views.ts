import { boundFeHost } from '../runtime/fe-host.ts';

/**
 * A window's connection to a terminal broker: a stream of bytes each way.
 *
 * **Bytes, because what crosses it is not the app's to read.** A terminal a person looks at is drawn from rows its broker
 * sends, many times a second, and a window sends its keys back: none of that is an event for a system to route or a view
 * for the backend to compute. So a window is handed the connection itself, and the API process is not on the path at all.
 * What it may say on it is what a view says: the main process ends the connection at anything else.
 *
 * One connection carries every session a window draws. What the bytes mean is the broker's protocol, which
 * `@apackdev/terminal-view`'s `TerminalClient` speaks; this is only how they travel.
 */
export interface TerminalViewStream {
  write(bytes: Uint8Array): void;
  /** Bytes as they arrive, in pieces of any size. The returned function stops them */
  onData(listener: (chunk: Uint8Array) => void): () => void;
  /** The connection is over and nothing more will arrive: the broker went, or `close` was called */
  onClose(listener: () => void): () => void;
  close(): void;
}

/**
 * Opens a connection to a terminal broker to draw its sessions: this app's own broker, or the one `target` names, as a
 * `TerminalSession` on another machine carries it.
 *
 * Where there is no broker to reach (a build without one, a test that bound none), the stream it answers with closes at
 * once.
 */
export function terminalViews(target?: string): TerminalViewStream {
  return boundFeHost().terminalViews?.(target) ?? noBroker();
}

/** The number a view attaches to for the session with this `TerminalSession.id`, on a connection to that session's broker */
export function sessionNumber(id: string): number {
  // The id begins with it, and goes on with what tells the session from one another broker gave the same number
  return Number.parseInt(id, 10);
}

/** A connection that is over as soon as anyone listens for it to be */
function noBroker(): TerminalViewStream {
  return {
    write: () => {},
    onData: () => () => {},
    onClose: (listener) => {
      queueMicrotask(listener);
      return () => {};
    },
    close: () => {},
  };
}
