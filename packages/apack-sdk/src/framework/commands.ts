// Commands: what a feature does when it is asked to, by name. Each is a plain function of one object, sync or async,
// and whoever asks gets how it ended: what it returned, or why it was not done.
//
// A command runs outside any step of a system, so nothing holds it to one turn and it may wait. A feature's
// `@apackdev/state` system answers asks too (`answers`), and is asked in exactly the same way; a command is for what
// needs no machine.

/** What a command may refuse as: its kinds, `'not-found' | 'taken'`, or each with the fields its refusal carries, `{ taken: { by: string } }` */
export type Refusals = string | Record<string, object>;

type RefusalKind<R> = [R] extends [string] ? R : keyof R & string;
// Asked for when the kind says it carries something, and only then
type RefusalDetail<R, K> = [R] extends [string]
  ? [detail?: object]
  : K extends keyof R
    ? {} extends R[K]
      ? [detail?: R[K]]
      : [detail: R[K]]
    : [detail?: object];

/**
 * What a command is given beside its arguments.
 *
 * A command that says what it may refuse as says so in the scope's type, and whoever asks then knows each kind by name:
 *
 * ```ts
 * rename: ({ id, name }: { id: IdOf<'Tag'>; name: string }, { refuse }: CommandScope<'not-found' | 'taken'>) => { … }
 * ```
 *
 * The second type is what it tells whoever asked before the answer: `CommandScope<'not-found', { read: number }>`.
 */
export interface CommandScope<Refuses extends Refusals = string, Progress = unknown> {
  /**
   * `throw refuse(kind, message, detail?)` answers with a failure whoever asked can act on: `kind` to branch on,
   * `message` to show, and `detail`'s fields beside them. Anything else a command throws is a bug: it is reported,
   * and answered as `failed`.
   */
  refuse<K extends RefusalKind<Refuses>>(this: void, kind: K, message: string, ...detail: RefusalDetail<Refuses, K>): Error;
  /** Aborts once nobody waits for the answer: whoever asked stopped or its window went, or the command's pack did */
  readonly signal: AbortSignal;
  /** Tells whoever asked something before the answer. Only they hear it */
  progress(this: void, update: Progress): void;
  /** The connection of the window or tool that asked. Absent when the backend did */
  readonly client?: string;
}

/**
 * One command of a feature.
 *
 * A plain function is one write unit: what it writes is kept when it returns, and none of it when it throws, a refusal
 * included. An `async` function opens each unit it writes in (`transact`), before or after waiting.
 */
export interface FeatureCommand {
  /** The kinds it may refuse as, beside the ones any ask can end with (`AskEnd`, `@apackdev/state`) */
  readonly refuses?: readonly string[];
  /** Does it. What it returns, or resolves to, is the answer */
  run(args: never, scope: CommandScope): unknown;
}

/** A feature's commands by name */
export type FeatureCommands = Readonly<Record<string, FeatureCommand>>;

type SaidInScope<Scope> =
  Scope extends CommandScope<infer Refuses, infer Progress>
    ? { refuses: [Refuses] extends [string] ? Record<Refuses, {}> : Refuses } & (unknown extends Progress ? {} : { progress: Progress })
    : {};

/**
 * A command as an ask: it takes what its function takes, answers with what that returns or resolves to, and its scope's
 * type says what it may be refused as, and what it tells whoever asked before the answer
 */
export type CommandAsk<Run> = Run extends (args: infer Args, scope: infer Scope) => infer Answer
  ? { args: unknown extends Args ? {} : Args; answer: Awaited<Answer> } & SaidInScope<Scope>
  : never;
