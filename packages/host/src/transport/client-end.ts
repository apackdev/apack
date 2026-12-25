// A client's end of its connection to the backend, a window's or a tool's alike.
import type { Port } from '@apackdev/link';
import { _askOver, type Message } from '@apackdev/sdk/events';
import { HOST } from '../refs.ts';

/** What a client is to the backend over their link: it is told things, and answers and shows none */
export const clientEnd = (tell: Port['tell']): Port => ({
  tell,
  ask: (_to, _name, _args, _heard, ended) => {
    ended({ ok: false, failure: { kind: 'unavailable', message: 'A client answers nothing' } });
    return () => {};
  },
  follow: (_feature, _view, _args, _shown, over) => {
    over({ kind: 'unavailable', message: 'A client has no views' });
    return { stop: () => {} };
  },
});

/** What the backend titles its report, to the connection it came on, of an event that no system takes */
export const refusedTell = (to: string, type: string): string => `Couldn't send ${type} to ${to}`;

/** A client's connection, as `tellAndWait` uses it */
export interface ClientConnection {
  readonly port: Pick<Port, 'tell' | 'ask'>;
  /** Hears each event that the backend tells this client, until what it returns is called */
  hear(listener: (event: Message['event']) => void): () => void;
}

/**
 * Tells a system an event for whoever has to know what became of it, a test or a driving run: resolves once it was handled,
 * and rejects with why no system takes it. Nothing answers a tell, but the backend says so to the connection it came on, and
 * a connection keeps its order: whatever becomes of an ask that follows it, that was heard before.
 */
export async function tellAndWait({ port, hear }: ClientConnection, to: string, event: Message['event']): Promise<void> {
  let refusal: string | undefined;
  const refused = refusedTell(to, event.type);
  const stop = hear(({ type, title, message }) => {
    if (type === 'SYSTEM_ERROR' && title === refused) refusal ??= String(message);
  });
  try {
    port.tell(to, event);
    const after = await _askOver(port, HOST.bus, 'handled', {});
    if (!after.ok && after.failure.kind === 'disconnected') refusal ??= after.failure.message;
  } finally {
    stop();
  }
  if (refusal !== undefined) throw new Error(refusal);
}
