// A shell that is started takes a while to be there, and what it is started for may be over by then: its terminal was
// closed, or the backend stops. Nobody would ever show it or end it, so whoever started it does.
import { afterEach, expect, it, vi } from 'vitest';
import { resetTestData, startApp, takeSystemErrors } from '@apackdev/tools/testing/harness';
import type { IdOf } from '@apackdev/sdk/define';
import { services } from '@apackdev/sdk/services';
import { newId } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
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

it('says of a shell that it could not end, whose terminal is closed already, that it may still be running', async () => {
  const { app, broker, id, answer } = await started();
  broker.refuseTerminate('broker-1', 'the broker has gone');
  expect(await app.ask('terminal', 'CLOSE', { terminalId: id })).toMatchObject({ ok: true });
  expect(takeSystemErrors()).toEqual([]);

  answer();
  await app.settle();
  expect(broker.live).toEqual(['broker-1']);
  expect(takeSystemErrors()).toEqual([
    expect.objectContaining({
      title: "Couldn't end a shell",
      message: 'The shell that was started for "tmp" may still be running.',
      operation: 'end',
      entityId: id,
    }),
  ]);
  await app.stop();
});

it.each(['the shell is found before it is ended', 'the shell is ended before it is looked for'] as const)(
  'ends the shell that a closed terminal was taking up, and starts none in its place: %s',
  async (order) => {
    const [found, ended] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    let looks = 0;
    // A shell that is started without a hook is asked for in the same turn, and not after a file was written
    settingsOf('terminal').set({ path: ['shellIntegration'], value: false });
    // The terminal looks for its shell first, and what closes it looks after that
    const broker = recordingBroker({ beforeAdopt: () => ((looks += 1) === 1 ? found : ended).promise });
    const { id: session } = await services.terminal.open({ cols: 80, rows: 24 }, { onExit() {} });
    const id = newId('Terminal');
    terminalCommands.create({ id, title: 'from before', shell: defaultShell(), cwd: '/tmp', session });
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();
    await vi.waitFor(() => expect(looks).toBe(1));
    const closed = app.ask('terminal', 'CLOSE', { terminalId: id });
    await vi.waitFor(() => expect(looks).toBe(2));

    const inOrder = order === 'the shell is found before it is ended' ? [found, ended] : [ended, found];
    for (const look of inOrder) {
      look.resolve();
      await app.settle();
    }
    expect(await closed).toMatchObject({ ok: true });
    expect(broker.adopted).toEqual([session, session]);
    expect(broker.terminated).toEqual([session]);
    expect(broker.opened, 'the one from before').toHaveLength(1);
    expect(terminalQueries.byId(id)).toBeUndefined();
    await app.stop();
  },
);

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
