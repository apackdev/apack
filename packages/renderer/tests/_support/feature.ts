// The backend's half of a feature, played for what a component follows and asks of it: each view and each command is a
// function the spec gives.
import type { AskFailure } from '@apackdev/state';
import { _settleAsk } from '@apackdev/sdk/events';
import type { FeClient } from '@apackdev/sdk/runtime';

type AskTypes = Record<string, { args: object; answer: unknown }>;
type Views<V> = { [K in keyof V]?: V[K] };
type Commands<Asks extends AskTypes> = {
  [K in keyof Asks]?: (args: Asks[K]['args']) => Asks[K]['answer'] | Promise<Asks[K]['answer']>;
};

/** What a command ends with instead of an answer, when it is thrown */
export class Refusal extends Error {
  readonly failure: AskFailure;
  constructor(kind: string, message: string, detail: object = {}) {
    super(message);
    this.failure = { ...detail, kind, message } as AskFailure;
  }
}

export function fakeFeature<V, Asks extends AskTypes>({ views, commands = {} }: { views: Views<V>; commands?: Commands<Asks> }) {
  type Update = Parameters<Parameters<FeClient['watchView']>[1]>[0];
  const followed = new Map<{ view: string }, () => void>();
  let commit = 0;
  /** What was asked, in order: the command's name and its arguments */
  const asked: [name: string, args: object][] = [];
  /** The arguments each view was last read with */
  const read: Record<string, unknown> = {};

  const client: FeClient = {
    watchView({ view, args }, deliver) {
      const update = () => {
        read[view] = args;
        let found: Update;
        try {
          const viewed = (views as Record<string, ((args: unknown) => unknown) | undefined>)[view];
          if (!viewed) throw new Error(`This spec has no view "${view}"`);
          found = { ok: true, value: viewed(args), commit };
        } catch (error) {
          found = { ok: false, error: (error as Error).message, commit };
        }
        deliver(found);
      };
      const following = { view };
      followed.set(following, update);
      queueMicrotask(() => followed.get(following)?.());
      return () => void followed.delete(following);
    },
    send({ event, call }) {
      const { type, ...args } = event;
      // Told of an ask nobody waits for any more, which here nothing needs to know
      if (type === 'ASK_CANCELLED') return;
      asked.push([type, args]);
      void answerOf(type, args).then((answer) => _settleAsk({ answering: call, event: { asked: type, ...answer } }));
    },
  };
  async function answerOf(name: string, args: object) {
    try {
      const command = (commands as Record<string, ((args: object) => unknown) | undefined>)[name];
      if (!command) throw new Refusal('unavailable', `This spec has no command "${name}"`);
      return { type: 'ASK_ANSWERED', answer: await command(args) };
    } catch (error) {
      return { type: 'ASK_FAILED', failure: error instanceof Refusal ? error.failure : { kind: 'failed', message: String(error) } };
    }
  }

  return {
    client,
    asked,
    read,
    /** Something changed: what is followed is read again, or the one view it changed */
    changed(only?: keyof V & string) {
      commit += 1;
      for (const [{ view }, update] of followed) if (!only || view === only) update();
    },
  };
}
