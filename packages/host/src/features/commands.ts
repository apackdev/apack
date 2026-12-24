import type { AskFailure, Outcome, State } from '@apackdev/state';
import type { Feature } from '@apackdev/sdk/define';
import type { CommandScope } from '@apackdev/sdk/framework';

/** What a host feature is asked: each ask with its arguments, its answer, and the kinds it may refuse as */
type AskTypes = Record<string, { args: object; answer: unknown; refuses?: string | Record<string, object> }>;

type RefusalKinds<A> = A extends { refuses: infer R } ? (R extends string ? R : keyof R & string) : never;

/** The commands that answer `Asks`, one for each */
export type CommandsFor<Asks extends AskTypes> = {
  readonly [K in keyof Asks & string]: {
    readonly refuses?: readonly RefusalKinds<Asks[K]>[];
    run(args: Asks[K]['args'], scope: CommandScope): Asks[K]['answer'] | Promise<Asks[K]['answer']>;
  };
};

/** How one of `Asks` ended */
export type AskOutcome<Asks extends AskTypes, K extends keyof Asks> = Outcome<Asks[K]['answer'], AskFailure<Asks[K]>>;

/** A host feature as a page has it (`useFeature`): by what it is asked, and by its views, each a function of what it is asked with */
export type HostFeature<Asks extends AskTypes, Views> = Feature<{}, {}, Views, {}, State<{}, never, Asks>>;
