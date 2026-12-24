import { afterEach, expect, it, vi } from 'vitest';
import { state } from '@apackdev/state';
import { testPack } from '@apackdev/host/testing';
import { resolveName } from '@apackdev/sdk/define';
import type { CatalogPack } from '@apackdev/sdk/framework';
import { createFePackRegistry } from '../../../../src/fe/pack-store.ts';
import { declaredSurfaces } from '../../../../src/fe/surface-selection.ts';
import { createShell, type ShellRuntime } from '../../../../src/features/application/fe/shell.ts';
import { hostManifest } from '../../../../src/features/manifest.ts';
import type { LoadedPackEntry } from '../../../../src/packs/layout-types.ts';
import { fakeShell } from './fakes.ts';

let app: ShellRuntime | undefined;
afterEach(() => {
  app?.stop();
  app = undefined;
});

const drawn = (label: string) => ({ surface: { label, state: state<{}, never>()({}), canvas: {} } });

/** The shell over the packs as a window knows them, of which each says what it has before its code is there */
function fixture() {
  const frontends = createFePackRegistry();
  frontends.registerPackFE({ id: 'host', features: { settings: drawn('Settings') } });
  const shell = fakeShell({ surfaces: frontends.surfaces() });
  const packs: CatalogPack[] = [{ manifest: hostManifest, enabled: true }];
  const listeners = new Set<() => void>();
  const running: LoadedPackEntry[] = [];
  const catalog = {
    status: vi.fn<() => 'loading' | 'ready' | 'disconnected'>(() => 'ready'),
    surfaces: () => declaredSurfaces(packs),
    offers: () => [],
    running: () => running,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  app = createShell({ ...shell.options, packs: frontends, catalog }, {}).start();
  const publish = () => {
    for (const listener of listeners) listener();
  };
  /** A pack with one surface, at `<id>/view` */
  const candidate = (id: string, isDefault = false, enabled = true) => {
    const surface = { label: id, icon: 'File', page: './page.vue', ...(isDefault && ({ default: true } as const)) } as const;
    const { manifest } = testPack({ id, features: { view: { surface } } });
    const pack = { id, manifest, registrationId: `runtime-${id}`, buildRevision: 'one' };
    const register = (registrationId = pack.registrationId) =>
      frontends.registerPackFE({ id, features: { view: drawn(id) } }, { build: pack.buildRevision, registrationId });
    return {
      pack,
      register,
      /** The pack is installed: declared, and running unless it is disabled */
      declare() {
        packs.push({ manifest, enabled, build: pack.buildRevision });
        if (enabled) running.push(pack);
        publish();
      },
      accept() {
        const surfaceIds = register().map((surface) => surface.id);
        app!.send({ type: 'PACK_FRONTEND_LOADED', packId: id, registrationId: pack.registrationId, surfaceIds });
      },
    };
  };
  return { shell, catalog, listeners, candidate, publish };
}

it('chooses the declared default independently of frontend delivery order, retaining host settings while it loads', () => {
  const f = fixture();
  const first = f.candidate('alpha', true);
  const second = f.candidate('zeta', true);
  first.declare();
  second.declare();
  second.accept();
  expect(app!.read()!.data.activeSurfaceId).toBe('host/settings');
  expect(app!.read()!.data.defaultSurfaceId).toBeNull();
  first.accept();
  expect(app!.read()!.data.activeSurfaceId).toBe('alpha/view');
  expect(app!.read()!.data.defaultSurfaceId).toBe('alpha/view');
  app!.stop();
  expect(f.listeners.size).toBe(0);
});

it('preserves saved selection and explicit navigation over a later default', () => {
  const f = fixture();
  const preferred = f.candidate('preferred');
  const defaultView = f.candidate('default', true);
  preferred.declare();
  defaultView.declare();
  f.shell.client.receive({
    to: 'host/application',
    event: { type: 'CLIENT_CONNECTED', surfaceVisibility: {}, lastActiveSurface: 'preferred/view' },
  });
  defaultView.accept();
  expect(app!.read()!.data.activeSurfaceId).toBe('host/settings');
  preferred.accept();
  expect(app!.read()!.data.activeSurfaceId).toBe('preferred/view');
  app!.send({ type: 'SELECT_SURFACE', surface: 'host/settings' });
  f.publish();
  expect(app!.read()!.data.activeSurfaceId).toBe('host/settings');
});

it('distinguishes unknown, disabled and failed destinations, without waiting for unrelated frontend imports', () => {
  const f = fixture();
  const disabled = f.candidate('disabled', false, false);
  disabled.declare();
  app!.send({ type: 'OPEN_SURFACE', surface: 'unknown/view', events: [] });
  expect(app!.read()!.data.awaitingSurface).toEqual([]);
  expect(f.shell.notify.error).toHaveBeenLastCalledWith("Couldn't open unknown/view", 'No installed pack has this view.');
  app!.send({ type: 'OPEN_SURFACE', surface: 'disabled/view', events: [] });
  expect(f.shell.notify.error).toHaveBeenLastCalledWith("Couldn't open disabled", expect.stringContaining('turned off'));
  const failed = f.candidate('failed');
  failed.declare();
  app!.send({ type: 'OPEN_SURFACE', surface: 'failed/view', events: [] });
  expect(app!.read()!.data.awaitingSurface).toHaveLength(1);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    app!.send({ type: 'PACK_FRONTENDS_SETTLED', failedPacks: [{ packId: 'failed', error: 'Import failed' }] });
  } finally {
    warn.mockRestore();
  }
  expect(f.shell.notify.error).toHaveBeenCalledWith("Couldn't open failed", "The view couldn't be loaded.");
  expect(app!.read()!.data.awaitingSurface).toEqual([]);
});

it('opens none but its own surfaces while it is not connected to say which packs run', () => {
  const f = fixture();
  const external = f.candidate('external');
  external.declare();
  external.accept();
  f.catalog.status.mockReturnValue('disconnected');
  f.publish();
  app!.send({ type: 'OPEN_SURFACE', surface: 'external/view', events: [] });
  expect(app!.read()!.data.activeSurfaceId).toBe('host/settings');
  expect(f.shell.notify.error).toHaveBeenLastCalledWith("Couldn't open external", expect.stringContaining("isn't connected"));
  f.catalog.status.mockReturnValue('ready');
  f.publish();
  app!.send({ type: 'OPEN_SURFACE', surface: 'external/view', events: [] });
  expect(app!.read()!.data.activeSurfaceId).toBe('external/view');
});

it('does not route new requests to an actor while its replacement binding awaits shell admission', () => {
  const f = fixture();
  const next = f.candidate('external');
  next.declare();
  next.accept();
  const delivered: unknown[] = [];
  const sub = app!.onEvent((record) => {
    if (record.to === 'external/view') delivered.push(record.event);
  });
  try {
    next.register('replacement');
    app!.send({ type: 'SELECT_SURFACE', surface: 'external/view' });
    expect(app!.read()!.data.activeSurfaceId).toBe('host/settings');
    app!.send({ type: 'SEND_TO_SURFACE', surface: 'external/view', events: [{ type: 'DO_WORK' }] });
    expect(delivered).toEqual([]);
    expect(app!.read()!.data.awaitingSurface).toHaveLength(1);
  } finally {
    sub.unsubscribe();
  }
});

it('steps over a declared tab whose frontend has not loaded', () => {
  const f = fixture();
  const alpha = f.candidate('alpha');
  const beta = f.candidate('beta');
  const gamma = f.candidate('gamma');
  alpha.declare();
  beta.declare();
  gamma.declare();
  alpha.accept();
  gamma.accept();
  app!.send({ type: 'SELECT_SURFACE', surface: 'alpha/view' });
  app!.send({ type: 'SWITCH_SURFACE_DOWN' });
  expect(app!.read()!.data.activeSurfaceId).toBe('gamma/view');
  app!.send({ type: 'SWITCH_SURFACE_UP' });
  expect(app!.read()!.data.activeSurfaceId).toBe('alpha/view');
});

it('starts every newly loaded surface actor before notifying shell subscribers', async () => {
  const f = fixture();
  const next = f.candidate('external');
  next.declare();
  f.shell.packFrontends.load.mockImplementation(async () => next.register());

  const missingOnNotify: string[] = [];
  const stop = app!.system.subscribe((changed) => {
    if (!changed.includes('host/application')) return;
    const snap = app!.read();
    if (!snap) return;
    for (const surfaceId of snap.data.surfaceIds) {
      if (!app!.readSurface(surfaceId)) missingOnNotify.push(surfaceId);
    }
  });
  try {
    f.shell.client.connect();
    await vi.waitFor(() => expect(app!.read()!.data.surfaceIds).toContain(resolveName('view', 'external')));
    expect(missingOnNotify).toEqual([]);
  } finally {
    stop();
  }
});
