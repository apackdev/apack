// Starts one backend state by itself and says what it did: what it broadcast, whether a write was made inside a step's
// transaction, and what the state library called a defect.
import { system } from '@apackdev/state';

export function startInstrumentedSystem<S>(ref: string, def: S, given?: Record<string, unknown>) {
  let txDepth = 0;
  const broadcasts: Array<{ to: string; event: Record<string, unknown> }> = [];
  const defects: unknown[] = [];
  const sys = system({
    side: 'backend',
    clock: {
      now: () => Date.now(),
      after: (ms, fn) => {
        const timer = setTimeout(fn, ms);
        return () => clearTimeout(timer);
      },
    },
    transact: (fn) => {
      txDepth += 1;
      try {
        return fn();
      } finally {
        txDepth -= 1;
      }
    },
    onDefect: (message) => {
      defects.push(message);
    },
  });
  sys.attach({
    tell: (to, event) => {
      broadcasts.push({ to, event: event as Record<string, unknown> });
    },
    ask: (_to, _name, _args, _progress, done) => {
      done({ ok: false, failure: { kind: 'unavailable', message: 'unused' } });
      return () => {};
    },
    follow: (_feature, _view, _args, _updated, failed) => {
      failed({ kind: 'unavailable', message: 'unused' });
      return { stop: () => {} };
    },
  });
  const start = sys.start as (r: string, d: unknown, g?: Record<string, unknown>) => ReturnType<typeof sys.start>;
  const handle = given ? start(ref, def, given) : start(ref, def);
  return {
    sys,
    handle,
    broadcasts,
    defects,
    inTransaction: () => txDepth > 0,
    ask: <K extends string>(name: K, args: Record<string, unknown>) =>
      sys.ask(handle, name as never, args as never) as Promise<
        | { readonly ok: true; readonly value: unknown }
        | { readonly ok: false; readonly failure: { readonly kind: string; readonly message: string } }
      >,
    askCancellable: <K extends string>(name: K, args: Record<string, unknown>) => {
      let resolve!: (outcome: unknown) => void;
      const promise = new Promise<unknown>((r) => {
        resolve = r;
      });
      const cancel = sys.port.ask(
        ref,
        name,
        args,
        () => {},
        (outcome) => resolve(outcome),
      );
      return { promise, cancel };
    },
    stop: () => sys.stop(),
  };
}
