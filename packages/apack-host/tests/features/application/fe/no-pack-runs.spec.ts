// A window of an app in which no pack runs: each was stopped as the app started, say. It is in Settings, at the page that
// says why, for a new person too: their welcome is a pack's, and nobody could get past one that never comes.
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Surface } from '@apackdev/sdk/fe';
import { createShell, settingsMachine, type ShellRuntime } from '../../../../src/fe/index.ts';
import { fakeShell, settle, surface } from './fakes.ts';

let shell: ReturnType<typeof fakeShell>;
let app: ShellRuntime;
let letter: object | undefined;

beforeEach(() => {
  letter = undefined;
  const settings = { ...surface('host/settings'), state: settingsMachine } as unknown as Surface;
  shell = fakeShell({ surfaces: [surface('host/developer'), settings], defaultSurface: null, welcome: () => letter });
  withoutTab('host/developer');
  app = createShell(shell.options).start();
});
afterEach(() => app.stop());

/** As a surface that is shown in the toolbar only once it is asked for */
const withoutTab = (id: string) => Object.assign(shell.declarations.get(id)!.declaration, { defaultVisible: false });

const hearFromBackend = (state: { hasOnboarded: boolean; lastActiveSurface?: string }) =>
  shell.client.receive({ to: 'host/application', event: { type: 'CLIENT_CONNECTED', surfaceVisibility: {}, ...state } });
/** A pack runs whose frontend brings a surface to open with, and the letter */
function runThePack() {
  shell.run({ id: 'mine' });
  shell.packFrontends.load.mockImplementation(async () => {
    letter = {};
    return [surface('mine/chat')];
  });
}

const window = () => {
  const { at, data } = app.read()!;
  const settings = app.readSurface('host/settings') as { data: { page: string } };
  return { at, shows: data.activeSurfaceId, chatMaximized: data.panelSizes.chatMaximized, page: settings.data.page };
};
const SETTINGS_AT_PACKS = { at: 'running.connected', shows: 'host/settings', chatMaximized: false, page: 'packs' };

it.each([
  ['a new person', { hasOnboarded: false }],
  ['someone who had a surface of a pack open', { hasOnboarded: true, lastActiveSurface: 'mine/chat' }],
])('is in Settings, at the packs, for %s', async (_who, state) => {
  shell.client.connect();
  hearFromBackend(state);
  await settle();
  expect(window()).toEqual(SETTINGS_AT_PACKS);
});

it('is there too for a new person of whom it hears once the frontends have loaded', async () => {
  shell.client.connect();
  await settle();
  hearFromBackend({ hasOnboarded: false });
  expect(window()).toEqual(SETTINGS_AT_PACKS);
});

it('takes a new person there when the frontend that was to bring their letter fails to load', async () => {
  shell.run({ id: 'mine' });
  shell.packFrontends.load.mockRejectedValue(new Error('its code is broken'));
  shell.client.connect();
  hearFromBackend({ hasOnboarded: false });
  expect(window()).toMatchObject({ at: 'onboarding.letter', chatMaximized: true });
  await settle();
  expect(window()).toEqual(SETTINGS_AT_PACKS);
});

it('leaves someone at the page they went to when the connection comes back', async () => {
  shell.client.connect();
  hearFromBackend({ hasOnboarded: true });
  app.send({ type: 'OPEN_SURFACE', surface: 'host/settings', events: [{ type: 'PAGE.OPEN', page: 'data' }] });

  shell.client.dropConnection();
  shell.client.connect();
  await settle();

  expect(window()).toMatchObject({ shows: 'host/settings', page: 'data' });
});

it('welcomes a new person where the letter comes, and leaves Settings at its first page', async () => {
  runThePack();
  shell.client.connect();
  hearFromBackend({ hasOnboarded: false });
  await settle();
  expect(window()).toMatchObject({ at: 'onboarding.letter', chatMaximized: true, page: 'application' });
});

it('leaves someone where they are when a pack stops later', async () => {
  runThePack();
  shell.client.connect();
  hearFromBackend({ hasOnboarded: true });
  await settle();
  app.send({ type: 'SELECT_SURFACE', surface: 'host/settings' });

  shell.run();
  await settle();

  expect(window()).toMatchObject({ shows: 'host/settings', page: 'application' });
});

it.each([
  ['its pack stops', () => shell.run()],
  [
    'its pack runs anew without it',
    () => {
      shell.packFrontends.load.mockResolvedValue([surface('mine/drafts')]);
      shell.run({ id: 'mine', registrationId: 'anew' });
    },
  ],
])('goes to a surface that has a tab from one that is gone, since %s', async (_why, change) => {
  shell.declareSurface(surface('mine/drafts'));
  withoutTab('mine/drafts');
  runThePack();
  shell.client.connect();
  hearFromBackend({ hasOnboarded: true });
  await settle();
  app.send({ type: 'SELECT_SURFACE', surface: 'mine/chat' });
  expect(window().shows).toBe('mine/chat');

  change();
  await settle();

  expect(window().shows).toBe('host/settings');
});
