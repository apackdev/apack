// The main process as a window knows it: what gives the window its ports and says how the backend is. At the other end of
// each port is a backend, which records what reaches it, and answers and shows what a case has it answer and show.
import { join, listen, memoryPair, type Failure, type Outcome, type Port, type Sending } from '@apackdev/link';
import type { _ApiStatusEvent, _BackendPortTransport } from '@apackdev/sdk/fe';

/** What a case answers. A refusal carries what its ask says of it beside a kind and a message */
type Answer = Outcome | { ok: false; failure: Failure & Readonly<Record<string, unknown>> };
type Asked = { to: string; name: string; args: unknown; answer(outcome: Answer): void; left: boolean };
type Followed = { view: string; show(update: unknown): void; stopped: boolean };

/** Lets everything sent over the link in memory arrive */
export const arrived = () => new Promise((resolve) => setTimeout(resolve, 0));

export function mainProcess(
  status: { running: boolean; error?: { message: string }; restartAttempts: number } = { running: false, restartAttempts: 0 },
) {
  let take: ((over: _BackendPortTransport, info: { generation: number }) => void) | undefined;
  /** Given before the window asked for one, which it then gets as it asks */
  let early: _BackendPortTransport | undefined;
  let tell!: (event: _ApiStatusEvent) => void;
  let generation = 0;
  return {
    /** What the window reaches it through */
    bridge: {
      backendPort: {
        connect(taking: NonNullable<typeof take>) {
          take = taking;
          if (early) take(early, { generation });
          early = undefined;
          return () => {};
        },
      },
      apiStatus: {
        getStatus: async () => ({ startupId: '', logPath: '', rendererLogPath: '', appEventsLogPath: '', ...status }),
        onEvent(heard: typeof tell) {
          tell = heard;
          return () => {};
        },
      },
    },
    status: (event: _ApiStatusEvent) => tell(event),
    /** Gives the window a port, with a backend at its other end */
    connect() {
      const [window, over] = memoryPair();
      const heard: string[] = [];
      const asked: Asked[] = [];
      const followed: Followed[] = [];
      const backend: Port = {
        tell: (to, event) => void heard.push(`tell ${to} ${(event as { type: string }).type}`),
        ask(to, name, args, _heard, answer) {
          const ask: Asked = { to, name, args, answer, left: false };
          heard.push(`ask ${to} ${name}`);
          asked.push(ask);
          return () => {
            ask.left = true;
          };
        },
        follow(feature, view, _args, show) {
          const following: Followed = { view: `${feature} ${view}`, show, stopped: false };
          heard.push(`follow ${feature} ${view}`);
          followed.push(following);
          return {
            stop: () => {
              following.stopped = true;
            },
            caughtUp: (then) => then(),
          };
        },
      };
      const toWindow = join(listen(over), backend);
      generation++;
      if (take) take(window as _BackendPortTransport, { generation });
      else early = window as _BackendPortTransport;
      return {
        heard,
        asked,
        followed,
        /** Shows the window the one view it follows by this name */
        show: (view: string, update: unknown) => followed.filter((each) => each.view === view && !each.stopped)[0]!.show(update),
        tell: (to: string, event: unknown, how?: Sending) => toWindow.tell(to, event, how),
        end: () => over.close(),
      };
    },
  };
}
