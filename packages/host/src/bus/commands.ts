// Runs the commands features declare (`PackFeature.commands`) for whoever asks.
//
// **The registry is what a command's code is**, as it is a view's: each ask finds the command in what its pack
// registers now. A pack registered again, or gone, stops what its earlier code still runs, and whoever asked is
// answered `abandoned`, as a system that stops answers its own.
import { types } from 'node:util';
import type { PortOutcome, Transact } from '@apackdev/state';
import type { CommandScope, FeatureCommand } from '@apackdev/sdk/framework';
import { splitRef } from '@apackdev/sdk/define';
import { reportError } from '@apackdev/sdk/events';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import type { PackRegistry } from '../packs/registry.ts';

/** What a command throws to refuse: made by its scope's `refuse`, and by nothing else */
class Refusal extends Error {
  readonly kind: string;
  readonly detail: object | undefined;

  constructor(kind: string, message: string, detail: object | undefined) {
    super(message);
    this.name = 'Refusal';
    this.kind = kind;
    this.detail = detail;
  }
}

const isPromise = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as { then?: unknown } | null | undefined)?.then === 'function';

/** Whether a command threw because its signal told it to stop */
const isStopping = (error: unknown, signal: AbortSignal): boolean =>
  signal.aborted && (error === signal.reason || (error instanceof Error && error.name === 'AbortError'));

/** The command the feature at `ref` declares as `name`, if it declares one */
export function findCommand(packs: Pick<PackRegistry, 'getPackRegistration'>, ref: string, name: string): FeatureCommand | undefined {
  const feature = splitRef(ref);
  const commands = feature && packs.getPackRegistration(feature.packId)?.features?.[feature.featureId]?.commands;
  return commands && Object.hasOwn(commands, name) ? commands[name] : undefined;
}

/** One ask of a command */
export interface CommandAsk {
  readonly ref: string;
  readonly name: string;
  readonly command: FeatureCommand;
  readonly args: object;
  /** The connection that asked; absent when the backend did */
  readonly client?: string;
  /** Hears what the command says before its answer */
  readonly onProgress: (update: unknown) => void;
  /** Hears how it ended, once, unless whoever asked had gone by then */
  readonly onDone: (outcome: PortOutcome) => void;
}

export interface CommandRunner {
  /** Runs a command; what it returns is called when whoever asked has gone, and aborts the command's `signal` */
  run(ask: CommandAsk): () => void;
  /** Stops the commands of the packs that `isOne` names, and answers whoever asked `abandoned`. None of them writes any more */
  end(isOne: (packId: string) => boolean): void;
  /** Follows the registered packs, so a command stops with its pack's code. What it returns stops every command */
  open(): () => void;
}

/** What a command's code is part of while it runs, with whatever it starts (`beginWork` of the bus) */
export interface CommandWork {
  run<T>(code: () => T): T;
  end(): void;
}

export function createCommandRunner(
  packs: Pick<PackRegistry, 'onRegistrationChanged'>,
  { transact, beginWork }: { transact: Transact; beginWork: () => CommandWork },
): CommandRunner {
  /** What stops each command that somebody waits for, and the pack whose code it runs */
  const running = new Map<AbortController, { packId: string; abandon(): void }>();
  /** The commands whose code has not ended, whether or not anybody still waits for them */
  const working = new Map<CommandWork, string>();

  const abandon = (packId?: string) => {
    for (const command of running.values()) if (packId === undefined || command.packId === packId) command.abandon();
  };

  return {
    run({ ref, name, command, args, client, onProgress, onDone }) {
      const stopping = new AbortController();
      const { signal } = stopping;
      const end = (outcome: PortOutcome) => {
        if (running.delete(stopping)) onDone(outcome);
      };
      const threw = (error: unknown) => {
        if (error instanceof Refusal) {
          end({ ok: false, failure: { ...error.detail, kind: error.kind, message: error.message } });
          return;
        }
        // Whoever asked is shown the failure; the report is for whoever wrote the command, so it interrupts nobody
        if (!isStopping(error, signal)) reportError({ source: ref, operation: name, severity: 'diagnostic', error });
        end({ ok: false, failure: { kind: 'failed', message: errorMessage(error) } });
      };
      const scope: CommandScope = {
        refuse: (kind, message, detail) => new Refusal(kind, message, detail),
        signal,
        progress: (update) => {
          if (running.has(stopping)) onProgress(update);
        },
        ...(client !== undefined && { client }),
      };

      const { packId } = splitRef(ref)!;
      const work = beginWork();
      working.set(work, packId);
      running.set(stopping, {
        packId,
        abandon: () => {
          end({ ok: false, failure: { kind: 'abandoned', message: `"${ref}" stopped before it answered "${name}"` } });
          stopping.abort(new Error(`"${ref}" stopped`));
        },
      });
      let answer: unknown;
      const call = () => {
        answer = work.run(() => command.run(args as never, scope));
      };
      try {
        // Told by the function and not by what it returns: a unit is opened before there is anything returned to look at
        if (types.isAsyncFunction(command.run)) call();
        else transact(call);
      } catch (error) {
        threw(error);
      }
      const hasEnded = () => void working.delete(work);
      // Once it threw this ends nothing, and still hears a promise whose unit could not be kept
      if (isPromise(answer)) {
        answer.then((value) => end({ ok: true, value }), threw);
        answer.then(hasEnded, hasEnded);
      } else {
        hasEnded();
        end({ ok: true, value: answer });
      }
      return () => {
        if (running.delete(stopping)) stopping.abort(new Error('Nobody waits for the answer'));
      };
    },

    end(isOne) {
      for (const [work, packId] of working) if (isOne(packId)) work.end();
      for (const command of running.values()) if (isOne(command.packId)) command.abandon();
    },

    open() {
      const unlisten = packs.onRegistrationChanged(abandon);
      return () => {
        unlisten();
        abandon();
      };
    },
  };
}
