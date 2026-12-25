// One of the host's own surfaces over a connection a spec plays: what it asks waits to be answered, and what it follows
// is shown what the spec says. The other half, what the backend answers, is `host-features.ts`.
import { system, type AnyEvent, type Asks, type EventsOf, type PortOutcome, type Shape, type ShapeOf, type State } from '@apackdev/state';
import { defectGuard } from '@apackdev/state/testing';

export function startHostSurface<M extends State<any, any, any>>(ref: string, state: M) {
  const guard = defectGuard();
  const sys = system({ side: 'window', onDefect: guard.onDefect });
  const asked: Array<{ ask: string; args: unknown; answer(outcome: PortOutcome): Promise<void>; left: boolean }> = [];
  const followed = new Map<string, (update: unknown) => void>();
  const told: unknown[] = [];
  sys.attach({
    tell: (to, event) => void told.push([to, event]),
    ask(to, name, args, _heard, ended) {
      const ask = {
        ask: `${to} ${name}`,
        args,
        left: false,
        /** Answers it, once the surface has taken the answer */
        async answer(outcome: PortOutcome) {
          ended(outcome);
          await new Promise((resolve) => setTimeout(resolve, 0));
        },
      };
      asked.push(ask);
      return () => {
        ask.left = true;
      };
    },
    follow(feature, view, _args, updated) {
      followed.set(`${feature} ${view}`, updated);
      return { stop: () => void followed.delete(`${feature} ${view}`) };
    },
  });
  const handle = sys.start(ref, state as State<Shape, AnyEvent, Asks>);
  return {
    asked,
    told,
    data: () => sys.read(handle).data as ShapeOf<M>['data'],
    send: (event: EventsOf<M>) => sys.send(handle, event),
    /** Shows the surface a view it follows, as `<feature> <view>` */
    show: (view: string, value: unknown) => followed.get(view)!({ ok: true, value }),
    /** Says of a view it follows, as `<feature> <view>`, that it could not be read, and why */
    refuse: (view: string, message: string) => followed.get(view)!({ ok: false, failure: { kind: 'failed', message } }),
    [Symbol.dispose]() {
      sys.stop();
      guard.assertNone();
      guard[Symbol.dispose]();
    },
  };
}
