// A shell that is started takes a while to be there, and what it is started for may be over by then: its terminal was
// closed, or the backend stops. Nobody would ever show it or end it, so whoever started it does.
import { afterEach, expect, it, vi } from 'vitest';
import { resetTestData, startApp } from '@apackdev/tools/testing/harness';
import type { IdOf } from '@apackdev/sdk/define';
import { services } from '@apackdev/sdk/services';
import { newId } from '#generated/ears.ts';
import { defaultShell } from '#features/terminal/be/known-shells.ts';
import { terminalCommands, terminalQueries } from '#features/terminal/be/repository/index.ts';
import { recordingBroker } from './_support/recording-broker.ts';

afterEach(resetTestData);

/** An app with one terminal of the run before, over a broker that answers when it is let */
async function started({ session }: { session?: string } = {}) {
  const gate = { open: Promise.withResolvers<void>(), reached: Promise.withResolvers<void>() };
  const held = () => {
    gate.reached.resolve();
    return gate.open.promise;
  };
  const broker = recordingBroker(session ? { beforeAdopt: held } : { beforeOpen: held });
  const id = newId('Terminal');
  terminalCommands.create({ id, title: 'from before', shell: defaultShell(), cwd: '/tmp', ...(session && { session }) });
  const app = await startApp({ systems: ['terminal'] });
  await app.connect();
  await gate.reached.promise;
  return { app, broker, id: id as IdOf, answer: gate.open.resolve };
}

it('ends the shell of a terminal that was closed while it was started, and closes it at once', async () => {
  const { app, broker, id, answer } = await started();
  const restarted = app.ask('terminal', 'RESTART', { terminalId: id });
  expect(await app.ask('terminal', 'CLOSE', { terminalId: id })).toMatchObject({ ok: true });
  expect(terminalQueries.byId(id)).toBeUndefined();
  expect(await restarted, 'what waited for its shell').toMatchObject({ ok: false, failure: { kind: 'not-found' } });

  answer();
  await vi.waitFor(() => expect(broker.terminated).toEqual(broker.opened.map((opened) => opened.id)));
  expect(broker.opened).toHaveLength(1);
  await app.stop();
});

it('ends a shell that is there only once the backend has stopped, whose terminal comes back at the next start', async () => {
  const { app, broker, id, answer } = await started();
  await app.stop();

  answer();
  await vi.waitFor(() => expect(broker.terminated).toEqual(broker.opened.map((opened) => opened.id)));
  expect(broker.opened).toHaveLength(1);
  expect(terminalQueries.byId(id)).toBeDefined();
});

it('leaves one running that it was taking up as the backend stopped, for the next start to take up', async () => {
  const { app, broker, answer } = await started({ session: 'broker-1' });
  // The one that is being looked for, which ran before this backend did
  await services.terminal.open({ cols: 80, rows: 24 }, { onExit() {} });
  await app.stop();

  answer();
  await vi.waitFor(() => expect(broker.adopted).toEqual(['broker-1']));
  await new Promise((resolve) => setImmediate(resolve));
  expect(broker.terminated).toEqual([]);
});
