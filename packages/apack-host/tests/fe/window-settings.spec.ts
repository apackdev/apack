// The settings as one window holds them: what its forms and packs read, and the changes they make
import { afterEach, expect, it, vi } from 'vitest';
import type { FeatureRef } from '@apackdev/sdk/ids';
import type { SettingsRecovery, SettingsSnapshot } from '@apackdev/sdk/types';
import { createWindowSettings, type AskSettings } from '../../src/fe/window-settings.ts';
import { createContributionCatalog } from '../../src/packs/catalog.ts';
import { appSettingsDefinition } from '../../src/features/settings/be/app-definition.ts';
import type { SettingsView } from '../../src/features/settings/asks.ts';

const app = { kind: 'app' } as const;
const NOTES = 'demo/notes' as FeatureRef;

const snapshot = ({ runId = 'run-one', features = {} }: { runId?: string; features?: Record<string, unknown> } = {}): SettingsSnapshot => ({
  runId,
  revision: 0,
  status: 'ready',
  catalog: createContributionCatalog(appSettingsDefinition).settings(),
  values: {
    app: structuredClone(appSettingsDefinition.defaults) as unknown as SettingsSnapshot['values']['app'],
    packs: {},
    features,
  },
});

afterEach(() => vi.restoreAllMocks());

/** A window's settings, and the backend it follows and asks: `tell` says what they are, `asked` what it was asked */
function window(answer: AskSettings = async () => ({ ok: true, value: undefined })) {
  let next: ((shown: SettingsView) => void) | undefined;
  const ask = vi.fn(answer);
  const settings = createWindowSettings((told) => {
    next = told;
    return () => {};
  }, ask);
  const tell = (shown: SettingsView) => next!(shown);
  /** Connects, with these as the first settings */
  const connect = async (shown: SettingsView = { snapshot: snapshot() }) => {
    const connected = settings.connect();
    tell(shown);
    await connected;
  };
  return { settings, ask, tell, connect };
}

it('follows the settings before any view or shell exists, and hands out copies', async () => {
  const { settings, tell, connect } = window();
  expect([settings.port.status(), settings.port.get(app)]).toEqual(['loading', undefined]);
  await connect();
  const changed = vi.fn();
  const stop = settings.port.subscribe(changed);
  expect(settings.port.status()).toBe('ready');

  const read = settings.port.get<{ personal: { name: string } }>(app)!;
  read.personal.name = 'changed by a form';
  settings.getSnapshot()!.values.app.personal.name = 'changed by a form';
  expect(settings.port.get(app)).toEqual(snapshot().values.app);

  const next = snapshot();
  next.values.app.personal.name = 'Ada';
  tell({ snapshot: next });
  expect(settings.port.get(app)).toMatchObject({ personal: { name: 'Ada' } });
  stop();
  tell({ snapshot: snapshot() });
  expect(changed).toHaveBeenCalledOnce();
});

it('says a change is saved or refused as its own ask was answered', async () => {
  const { settings, connect } = window(async (name, args) =>
    name === 'reset'
      ? { ok: false, failure: { kind: 'refused', message: 'one; two', problems: ['one', 'two'] } }
      : (args as { path?: string[] }).path?.[0] === 'projects'
        ? { ok: false, failure: { kind: 'disconnected', message: 'The link closed' } }
        : { ok: true, value: undefined },
  );
  await connect();

  const [name, projects, reset] = await Promise.all([
    settings.port.update(app, ['personal', 'name'], 'Ada'),
    settings.port.update(app, ['projects'], ['one']),
    settings.port.reset(app),
  ]);
  expect(name).toEqual({ status: 'saved' });
  expect(projects).toEqual({ status: 'refused', problems: ['The link closed'] });
  expect(reset).toEqual({ status: 'refused', problems: ['one', 'two'] });
});

it('asks for one setting back at its default by its path, and for all an owner has without one', async () => {
  const { settings, ask, connect } = window();
  await connect();
  await settings.port.reset(app, ['personal', 'name']);
  await settings.port.reset(app);
  expect(ask.mock.calls).toEqual([
    ['reset', { target: app, path: ['personal', 'name'] }],
    ['reset', { target: app }],
  ]);
});

it('changes what this window shows, unless the form says what it was editing', async () => {
  const { settings, ask, connect } = window();
  await connect();
  await settings.port.update(app, ['projects'], ['one']);
  await settings.port.update({ kind: 'feature', featureRef: NOTES }, ['limit'], 3);
  const edited = { runId: 'run-one', expected: { exists: true, value: 'Grace' } } as const;
  await settings.port.update(app, ['personal', 'name'], 'Ada', edited);
  await settings.replaceAll({ app: {} }, edited);
  await settings.resetAll();

  expect(ask.mock.calls).toEqual([
    ['update', { target: app, path: ['projects'], value: ['one'], condition: { runId: 'run-one', expected: { exists: true, value: [] } } }],
    [
      'update',
      {
        target: { kind: 'feature', featureRef: NOTES },
        path: ['limit'],
        value: 3,
        condition: { runId: 'run-one', expected: { exists: false } },
      },
    ],
    ['update', { target: app, path: ['personal', 'name'], value: 'Ada', condition: edited }],
    ['replace', { data: { app: {} }, condition: edited }],
    ['resetAll', {}],
  ]);
  // The answer says it was stored; the settings themselves come as they do to every window
  expect(settings.port.get(app)).toMatchObject({ projects: [] });
});

it('asks for nothing while the settings have not loaded or the connection is gone', async () => {
  const { settings, ask, connect } = window();
  const notLoaded = { status: 'refused', problems: ['Settings have not loaded.'] };
  expect(await settings.port.update(app, ['projects'], [])).toEqual(notLoaded);
  expect(await settings.port.reset(app)).toEqual(notLoaded);
  await connect();
  settings.disconnect();
  expect(settings.port.status()).toBe('disconnected');
  expect(settings.port.get(app)).toMatchObject({ projects: [] });
  expect(await settings.port.update(app, ['projects'], [])).toEqual(notLoaded);
  expect(ask).not.toHaveBeenCalled();
});

it('refuses data that sending would drop or turn into another value, without invoking accessors', async () => {
  const { settings, ask, connect } = window();
  await connect();
  const getter = vi.fn(() => 'would be normalized');
  class SettingsValue {
    name = 'would lose its prototype';
  }
  for (const value of [
    () => {},
    Object.defineProperty({}, 'name', { enumerable: true, get: getter }),
    Object.defineProperty({}, 'name', { value: 'would be dropped' }),
    { [Symbol('hidden')]: 'would be dropped' },
    new SettingsValue(),
  ]) {
    const refused = { status: 'refused', problems: ['Settings changes must contain ordinary JSON data.'] };
    expect(await settings.port.update(app, ['personal'], value)).toEqual(refused);
    expect(await settings.replaceAll(value, { runId: 'run-one', expected: { exists: true, value: {} } })).toEqual(refused);
  }
  expect(getter).not.toHaveBeenCalled();
  expect(ask).not.toHaveBeenCalled();
});

it('shows a store being replaced as such, and settings that need repair only to whoever asks for the recovery', async () => {
  const { settings, ask, tell, connect } = window();
  await connect({ snapshot: { ...snapshot(), status: 'replacing' } });
  expect(settings.port.status()).toBe('replacing');

  const version = { runId: 'run-one', revision: 1 };
  const recovery: SettingsRecovery = { version, problems: [{ target: app, path: ['projects'], message: 'must be array' }] };
  tell({ recovery });
  expect([settings.port.status(), settings.port.get(app), settings.getSnapshot()]).toEqual(['loading', undefined, undefined]);
  expect(settings.getRecovery()).toEqual(recovery);
  expect((await settings.port.update(app, ['projects'], [])).status).toBe('refused');
  expect(ask).not.toHaveBeenCalled();

  expect(await settings.recover({ version, reset: [app] })).toEqual({ status: 'saved' });
  expect(ask).toHaveBeenCalledWith('recover', { request: { version, reset: [app] } });
  tell({ recovery: { version: { ...version, revision: 2 }, problems: [] } });
  // The app starts again with the repaired settings; until then they are only no longer broken
  expect(settings.getRecovery()?.problems).toEqual([]);
  expect(settings.getSnapshot()).toBeUndefined();
});

it("tells each change of a feature's settings once, one made while disconnected included, and the first load as none", async () => {
  const { settings, tell, connect } = window();
  const changed = vi.fn();
  settings.onFeatureChanged(changed);
  await connect({ snapshot: snapshot({ features: { [NOTES]: { limit: 1 }, 'demo/memos': { on: true } } }) });
  expect(changed).not.toHaveBeenCalled();

  tell({ snapshot: snapshot({ features: { [NOTES]: { limit: 2 }, 'demo/memos': { on: true } } }) });
  expect(changed.mock.calls).toEqual([[NOTES, { limit: 2 }]]);
  tell({ snapshot: snapshot({ features: { [NOTES]: { limit: 2 }, 'demo/memos': { on: true } } }) });
  expect(changed).toHaveBeenCalledOnce();

  settings.disconnect();
  await connect({ snapshot: snapshot({ runId: 'run-two', features: { [NOTES]: { limit: 3 }, 'demo/memos': { on: true } } }) });
  expect(changed.mock.calls.slice(1)).toEqual([[NOTES, { limit: 3 }]]);

  // The listener's to change
  changed.mock.calls[1]![1].limit = 99;
  expect(settings.port.get({ kind: 'feature', featureRef: NOTES })).toEqual({ limit: 3 });
});

it('tells every listener whatever another does', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { settings, connect } = window();
  settings.port.subscribe(() => {
    throw new Error('broken form');
  });
  const heard = vi.fn();
  settings.port.subscribe(heard);
  await connect();
  expect(heard).toHaveBeenCalled();
});
