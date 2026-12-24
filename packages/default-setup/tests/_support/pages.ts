// The Pages feature as the app runs it, for the specs of what it does.
import type { Outcome } from '@apackdev/state';
import type { FeatureAsks } from '@apackdev/sdk/define';
import { getShippedDocuments } from '@apackdev/sdk/framework';
import { startApp, type StartAppOptions } from '@apackdev/testing/harness';
import { upsert } from '#generated/ears.ts';
import { packId } from '#generated/ref.ts';
import { packPagesOf, type PageId } from '#features/pages/entities.ts';
import type { pages } from '#features/pages/feature.ts';
import { readPages } from '#features/pages/transfer.ts';
import { treeOf, titleOf } from '#features/pages/tree.ts';
import { views } from '#features/pages/views.ts';

type Asks = FeatureAsks<typeof pages>;
type Answered = { readonly [Name in keyof Asks]: (args?: Asks[Name]['args']) => Promise<Outcome<Asks[Name]['answer'], Refused>> };
interface Refused {
  kind: string;
  message: string;
  [detail: string]: unknown;
}

/** Leaves out the pages this pack ships, as if the user had deleted them, so a test has those it makes and no others */
async function leaveOutShipped() {
  const folder = getShippedDocuments().get(packId);
  if (!folder) return;
  const { pages: shipped } = await readPages(folder, packId);
  upsert('PackPages', { id: packPagesOf(packId), written: Object.fromEntries(shipped.map(({ id }) => [id, ''])) });
}

/** Starts the app with the feature in it, and no page. `run.move({ … })` asks a command as the window `client` does */
export async function startPages({ client, clock }: { client?: string } & Pick<StartAppOptions, 'clock'> = { client: 'window' }) {
  await leaveOutShipped();
  const app = await startApp({ systems: ['pages'], clock });
  await app.connect();
  const run = new Proxy({} as Answered, {
    // An `await` of something that holds this looks for a `then`, which is no command
    get: (_none, name: string) => (name === 'then' ? undefined : (args?: object) => app.ask('pages', name, args, { client })),
  });
  return {
    run,
    /** What a view answers, from its first answer on */
    watch: <Name extends keyof typeof views>(name: Name, args?: Parameters<(typeof views)[Name]>[0]) =>
      app.watchView<ReturnType<(typeof views)[Name]>>('pages', name, args),
    /** Sends the feature's system an event, as the app does */
    send: (event: { type: string; [field: string]: unknown }) => app.send('pages', event),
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
