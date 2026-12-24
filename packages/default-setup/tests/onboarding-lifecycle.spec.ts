// Each case starts the app and runs its first setup through
import { expect, it, onTestFinished } from 'vitest';
import { startApp, type TestApp } from '@apackdev/testing/harness';
import { settles } from '@apackdev/sdk/testing';
import { services } from '@apackdev/sdk/services';
import { transact, write } from '#generated/ears.ts';
import { packSettingsOf } from '#generated/settings.ts';
import { threadQueries } from '#features/threads/be/repository/index.ts';
import { noteActions } from './_support/chat-flows.ts';

const thread = () => threadQueries.idByRole('assistant_birth');
const progress = () => {
  const id = thread();
  return id ? threadQueries.byId(id)?.context?.onboarding : undefined;
};

async function start() {
  const { ran, stop } = noteActions();
  onTestFinished(stop);
  const app = await startApp({ systems: ['threads', 'brain'] });
  return { app, setups: () => ran.filter(({ action, result }) => action === 'Init Onboarding' && result !== undefined) };
}
async function setUpOnce(app: TestApp, setups: () => unknown[]) {
  await settles(() => expect(setups()).toHaveLength(1));
  expect(progress()).toMatchObject({ step: 'welcome', threadId: thread() });
  expect(app.emitted('threads').some((event) => event.type === 'SHOW_THREAD')).toBe(true);
}

it('starts once a window is there, without keys, and once across connections and a reset of the settings', async () => {
  const { app, setups } = await start();
  expect(thread()).toBeUndefined();
  await app.connect();
  await setUpOnce(app, setups);
  const first = thread();
  const state = structuredClone(progress());
  await app.connect();
  await app.connect();
  expect(await app.ask('host/settings', { type: 'resetAll' })).toMatchObject({ ok: true });
  await app.settle();
  expect(setups()).toHaveLength(1);
  expect(thread()).toBe(first);
  expect(progress()).toEqual(state);
  expect(packSettingsOf('assistant').get()).toEqual({ name: '' });
});

it('goes on where it was in an app that starts again', async () => {
  const before = await start();
  await before.app.connect();
  await setUpOnce(before.app, before.setups);
  const first = thread();
  const state = structuredClone(progress());
  await before.app.stop();

  const { app, setups } = await start();
  await app.connect();
  await settles(() => expect(setups()).toMatchObject([{ result: { created: false } }]));
  expect(thread()).toBe(first);
  expect(progress()).toEqual(state);
});

it('starts again on data that took the place of what there was', async () => {
  const { app, setups } = await start();
  await app.connect();
  await setUpOnce(app, setups);
  const first = thread()!;
  transact(() => write(first).destroy());
  app.send('brain', { type: 'DATA_REPLACED' });
  await settles(() => expect(setups()).toHaveLength(2));
  expect(progress()).toMatchObject({ step: 'welcome', threadId: thread() });
  expect(thread()).not.toBe(first);
});

it('leaves one that was completed alone', async () => {
  services.onboarding.complete();
  const { app, setups } = await start();
  await app.connect();
  expect(setups()).toEqual([]);
  expect(thread()).toBeUndefined();
});
