// Commands: what a feature does when it is asked to, by name. Each is a plain function of one object, sync or async,
// and whoever asks gets how it ended: what it returned, or why it was not done.
//
// A command runs outside any step of a system, so nothing holds it to one turn and it may wait. A feature's
// `@apackdev/state` system answers asks too (`answers`), and is asked in exactly the same way; a command is for what
// needs no machine.

/** What a command is given beside its arguments */
export interface CommandScope {
  /**
   * `throw refuse(kind, message, detail?)` answers with a failure whoever asked can act on: `kind` to branch on,
   * `message` to show, and `detail`'s fields beside them. Anything else a command throws is a bug: it is reported,
   * and answered as `failed`.
   */
  refuse(this: void, kind: string, message: string, detail?: object): Error;
  /** Aborts once nobody waits for the answer: whoever asked stopped or its window went, or the command's pack did */
  readonly signal: AbortSignal;
  /** Tells whoever asked something before the answer. Only they hear it */
  progress(this: void, update: unknown): void;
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
