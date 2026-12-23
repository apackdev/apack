import type { Port } from '@apackdev/link';

/** What a client (a window, a tool) is to the backend over their link: it is told things, and answers and shows none */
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
