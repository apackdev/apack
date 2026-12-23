// The Pages feature as the app runs it, for the specs of what it does.
import type { Outcome } from '@apackdev/state';
import { definePack, type FeatureAsks } from '@apackdev/sdk/define';
import { describePack, registrationOf } from '@apackdev/sdk/framework';
import { startTestRuntime } from '@apackdev/sdk/testing';
import { registerPack, startApp } from '@apackdev/testing/harness';
import { PACK } from '#features/pages/doors.ts';
import type { PageId } from '#features/pages/entities.ts';
import { pages } from '#features/pages/feature.ts';
import { treeOf, titleOf } from '#features/pages/tree.ts';
import { views } from '#features/pages/views.ts';

const pack = definePack({ id: PACK, name: 'Pages', features: { pages } });
const { ears, ...registration } = registrationOf(pack, describePack(pack, { version: '1.0.0' }));
startTestRuntime({
  entityTypes: Object.values(ears!.entities),
  relationKinds: Object.values(ears!.relKinds),
  rowRules: ears!.rowRules,
  rowDefaults: ears!.defaults,
  relationRules: ears!.relationRules,
});
// The SDK declares a `Document` and a `contains` of its own, which no pack may beside it. This one's are in the test's
// database already, so all the registry is told is that a projection may read them
registerPack({
  ...registration,
  ears: { entities: {}, relKinds: {}, roles: {}, rowRules: { Document: { required: [], changeOrder: true } } },
});

type Asks = FeatureAsks<typeof pages>;
type Answered = { readonly [Name in keyof Asks]: (args?: Asks[Name]['args']) => Promise<Outcome<Asks[Name]['answer'], Refused>> };
interface Refused {
  kind: string;
  message: string;
  [detail: string]: unknown;
}

/** Starts the app with the feature in it. `run.move({ … })` asks a command as the window `from` does */
export async function startPages(from: { client?: string } = { client: 'window' }) {
  const app = await startApp({ systems: [`${PACK}/pages`] });
  await app.connect();
  const run = new Proxy({} as Answered, {
    // An `await` of something that holds this looks for a `then`, which is no command
    get: (_none, name: string) =>
      name === 'then' ? undefined : (args?: object) => app.ask(`${PACK}/pages`, { ...args, type: name }, from),
  });
  return {
    run,
    /** What a view answers, from its first answer on */
    watch: <Name extends keyof typeof views>(name: Name, args?: Parameters<(typeof views)[Name]>[0]) =>
      app.watchView<ReturnType<(typeof views)[Name]>>(`${PACK}/pages`, name, args),
    /** Sends the feature's system an event, as the app does */
    send: (event: { type: string; [field: string]: unknown }) => app.send(`${PACK}/pages`, event),
    settle: () => app.settle(),
  };
}

/** What a command answered. One that was refused fails the test, saying why */
export async function answerOf<T>(asked: Promise<Outcome<T, Refused>>): Promise<T> {
  const outcome = await asked;
  if (!outcome.ok) throw new Error(`Refused as ${outcome.failure.kind}: ${outcome.failure.message}`);
  return outcome.value;
}

/** Why a command was refused, which it had to be */
export async function refusalOf(asked: Promise<Outcome<unknown, Refused>>): Promise<Refused> {
  const outcome = await asked;
  if (outcome.ok) throw new Error('It was done, and should have been refused');
  return outcome.failure;
}

/** The tree in one line: `Home(Plans(Now) Later) Ideas` */
export function drawn(): string {
  const tree = treeOf(views.tree());
  const under = (id?: PageId): string =>
    tree
      .under(id)
      .map((page) => titleOf(page) + (tree.under(page.id).length > 0 ? `(${under(page.id)})` : ''))
      .join(' ');
  return under();
}
