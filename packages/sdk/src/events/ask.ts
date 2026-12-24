// An ask in types: what a system's contract or a command declares of one, and what whoever asks it gets.
import type { Outcome, Port, PortSending } from '@apackdev/state';

/** One ask that a system answers, as its contract declares it under `asks` */
export interface AskDeclaration {
  /** What it is asked with. Nothing when absent */
  args?: object;
  /** What it is answered with. Absent, or `void`, for one that is only done */
  answer?: unknown;
  /**
   * The ways it may be refused that whoever asked can act on, each with the data the refusal carries beside its kind and
   * message: `{ 'name-taken': { existingId: string } }`. The ends that any ask can have (`AskEnd`) are not declared
   */
  refuses?: Record<string, object>;
  /** What whoever asked hears before the answer, each time there is something to say. Absent for an ask that only answers */
  progress?: unknown;
}

/** The asks a contract declares, by name; none when it declares none */
export type ContractAsks<C> = C extends { asks: infer Asks } ? Asks : {};

/**
 * One `AskDeclaration` normalized to `@apackdev/state`'s `AskShape`: `args` defaults to `{}`,
 * `answer` defaults to `void`, and `refuses` / `progress` are carried through when declared.
 */
export type NormalizeAsk<D> = {
  args: D extends { args: infer P extends object } ? P : {};
  answer: D extends { answer: infer A } ? A : void;
} & (D extends { refuses: infer R extends string | Record<string, object> } ? { refuses: R } : {})
  & (D extends { progress: infer P } ? { progress: P } : {});

/** A contract's `asks` map normalized to `@apackdev/state`'s `Asks` (`{}` when absent or `never`). */
export type NormalizeAsks<M> = [M] extends [never] ? {} : { [K in keyof M & string]: NormalizeAsk<M[K]> };

/** How an ask ended, where nothing types it */
export type UntypedAskOutcome = Outcome<unknown, { readonly kind: string; readonly message: string }>;

/** The name of what a feature is asked. What it is asked with comes after: `ask('notes', 'DELETE_NOTE', { id })` */
export type AskName = string & {};

/** What an ask takes beside its arguments */
export interface AskOptions<P = unknown> {
  /** Stops the ask: its promise rejects with the signal's reason, and the `signal` of what is answering aborts */
  signal?: AbortSignal;
  /** Called with each thing that is said before the answer */
  heard?: (update: P) => void;
}

/**
 * @internal Asks over `port` and resolves with how it ended. Aborting `signal` tells whoever is answering that nobody
 * waits any more, and rejects with its reason.
 */
export function _askOver(
  port: Pick<Port, 'ask'>,
  to: string,
  name: string,
  args: unknown,
  { signal, heard }: AskOptions = {},
  how?: PortSending,
): Promise<UntypedAskOutcome> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    // Answered before `ask` has returned, there is nothing left to leave
    let leave: (() => void) | undefined;
    const abort = () => {
      leave?.();
      reject(signal!.reason);
    };
    signal?.addEventListener('abort', abort, { once: true });
    leave = port.ask(
      to,
      name,
      args,
      (update) => heard?.(update),
      (outcome) => {
        signal?.removeEventListener('abort', abort);
        resolve(outcome);
      },
      how,
    );
  });
}
