// An app of one pack, whose one feature keeps memos, served to windows as `server.ts` serves the app: its bus and its views
// behind the link bus, over links in memory.
import { dial, join, memoryPair, type Traffic, type Transport } from '@apackdev/link';
import { forNet, type PortOutcome } from '@apackdev/state';
import { createAppBus } from '@apackdev/host/bus';
import { createNativePackTestRegistry } from '@apackdev/host/testing';
import { clientEnd } from '@apackdev/host/transport/client-end';
import { createViewHost } from '@apackdev/host/views';
import { boundEars, untypedCreate, untypedQuery } from '@apackdev/sdk/ears';
import { currentClient, untypedBroadcast, untypedSendToWindow } from '@apackdev/sdk/events';
import { defineViews, type CommandScope, type ViewUpdate } from '@apackdev/sdk/framework';
import { startTestRuntime, testRootEvents, type TestRuntimeStartOptions } from '@apackdev/sdk/testing';
import { createLinkBus } from '../../src/transport/link-bus.ts';

export const MEMOS = 'memo-pack/memos';

type Told = { type: 'ADD'; text: string } | { type: 'SHOW_ME' };
type Asked = {
  COUNT: { args: {}; answer: number };
  CREATE: { args: { text: string }; answer: string; refuses: 'taken' };
  WAIT: { args: {}; answer: string; progress: string };
  /** Answered with what it was asked with */
  ECHO: { args: Record<string, string>; answer: Record<string, string> };
};
interface Net {
  systems: { [MEMOS]: { events: Told; asks: Asked } };
  surfaces: {};
  views: {};
  peers: {};
}

/** Something that a window was told, answered or shown: which of these, and what */
export type Heard = readonly ['told' | 'said' | 'answered' | 'shown', ...unknown[]];

/** What waits for a case to answer it, asked of the system or of a command */
export interface Waiting {
  readonly by: string | undefined;
  readonly signal: AbortSignal;
  answer(value: string): void;
}

export function startMemoApp(options: Pick<TestRuntimeStartOptions, 'clock'> = {}) {
  const packs = createNativePackTestRegistry();
  startTestRuntime({ ...options, packs, entityTypes: ['Memo'] });
  const texts = () =>
    untypedQuery('Memo')
      .pick(['text'])
      .map(({ text }) => String(text));
  /** Keeps a memo, unless there is one that says the same, and says so to every window */
  const keep = (text: string, { refuse }: { refuse(kind: 'taken', message: string): Error }) => {
    if (texts().includes(text)) throw refuse('taken', `There is a memo "${text}" already`);
    untypedCreate('Memo', { text });
    untypedBroadcast(MEMOS, { type: 'ADDED', text });
    return text;
  };
  const waiting: Waiting[] = [];
  const wait = ({ signal, progress }: Pick<CommandScope, 'signal' | 'progress'>) => {
    progress('waiting');
    return new Promise<string>((answer) => waiting.push({ by: currentClient(), signal, answer }));
  };
  // The shell of each window, which hears that it has connected and what went wrong
  packs.registerPack({ id: 'host', features: { application: { surface: { receives: ['CLIENT_CONNECTED', 'SYSTEM_ERROR'] } } } });
  packs.registerPack({
    id: 'memo-pack',
    features: {
      memos: {
        system: {
          machine: forNet<Net>()<{}, Told, Asked>()({
            on: {
              ADD: ({ text }) => void keep(text, { refuse: (_kind, message) => new Error(message) }),
              SHOW_ME: () => untypedSendToWindow(currentClient()!, MEMOS, { type: 'SHOWN' }),
            },
            answers: {
              COUNT: () => texts().length,
              CREATE: ({ text }, scope) => keep(text, scope),
              WAIT: (_args, scope) => wait(scope),
              ECHO: (args) => ({ ...args }),
            },
          }),
          receives: ['ADD', 'SHOW_ME'],
          asks: { COUNT: [], CREATE: ['taken'], WAIT: [], ECHO: [] },
        },
        commands: {
          create: { refuses: ['taken'], run: ({ text }: { text: string }, scope: CommandScope) => keep(text, scope) },
          wait: { run: async (_args: object, scope: CommandScope) => wait(scope) },
          echo: { run: (args: object) => args },
        },
        surface: { receives: ['ADDED', 'SHOWN'] },
        views: defineViews({ texts }),
      },
    },
  });
  const bus = createAppBus(packs).start();
  const views = createViewHost({ ears: boundEars, packs, systems: bus });
  const windows = createLinkBus({ packs, bus, views, rootEvents: testRootEvents });

  return {
    views,
    waiting,
    /** Opens a window: the renderer's end of a link that the app serves as `name` */
    openWindow(name: string, [here, there]: readonly [Transport, Transport] = memoryPair()) {
      /** What the API does once the port has closed, since none is dialled again (`tool-server.ts`) */
      const gone = () => windows.gone(name);
      there.onClose(gone);
      windows.take(there, name);
      const link = dial(here);
      const frames: Array<Pick<Traffic, 'direction' | 'size'> & { kind: string }> = [];
      link.onTraffic((frame) => {
        frames.push({ direction: frame.direction, kind: 'private' in frame ? 'private' : frame.kind, size: frame.size });
      });
      const heard: Heard[] = [];
      const backend = join(
        link,
        clientEnd((to, event, how) => heard.push(['told', to, event, ...(how?.cause ? [how.cause] : [])])),
      );
      return {
        backend,
        /** What it was told, answered and shown, in order */
        heard,
        /** The frames on its port since they were last taken */
        takeFrames: () => frames.splice(0),
        ask: (askName: string, args: object = {}) =>
          backend.ask(
            MEMOS,
            askName,
            args,
            (update) => heard.push(['said', askName, update]),
            (outcome: PortOutcome) => heard.push(['answered', askName, outcome.ok ? outcome.value : outcome.failure.kind]),
          ),
        follow: () =>
          backend.follow(
            MEMOS,
            'texts',
            {},
            (update) => {
              const shown = update as ViewUpdate<string[]>;
              heard.push(['shown', shown.ok ? shown.value : shown.error]);
            },
            () => {},
          ),
        close: () => link.close(),
        gone,
      };
    },
    /** Every connection ends, and then what served them */
    close() {
      windows.close('ended');
      views.close();
      bus.stop();
    },
  };
}
