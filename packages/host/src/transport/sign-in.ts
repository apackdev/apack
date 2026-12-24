// What a connection to the tool socket says first: the token of this run of the app, which `api-runtime.json` holds for
// whoever may read it (`tool-socket.ts`).
import * as crypto from 'node:crypto';
import type { Port } from '@apackdev/link';

/** What it asks first, of `host/bus`, with `{ token }` */
export const SIGN_IN = 'signIn';

const digest = (text: string) => crypto.createHash('sha256').update(text, 'utf8').digest();

/** `port`, for a connection that has said `token`. Until it has, nothing it tells, asks or follows gets there */
export function behindSignIn(port: Port, token: string, signedIn: () => void): Port {
  const refusal = { kind: 'forbidden', message: "This connection hasn't said the app's token" };
  // Compared by digest, so that how long it takes says nothing of the token
  const isToken = (said: unknown) => typeof said === 'string' && crypto.timingSafeEqual(digest(said), digest(token));
  let open = false;
  return {
    tell: (...told) => {
      if (open) port.tell(...told);
    },
    ask(to, name, args, heard, ended, how) {
      if (open) return port.ask(to, name, args, heard, ended, how);
      open = name === SIGN_IN && isToken((args as { token?: unknown } | null)?.token);
      ended(open ? { ok: true, value: undefined } : { ok: false, failure: refusal });
      if (open) signedIn();
      return () => {};
    },
    follow(...asked) {
      if (open) return port.follow(...asked);
      const over = asked[4];
      over(refusal);
      return { stop: () => {} };
    },
  };
}
