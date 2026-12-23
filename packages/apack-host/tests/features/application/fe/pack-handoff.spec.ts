import type { FeatureRef } from '@apackdev/sdk/ids';
import { createNativeFrontendTestRegistry } from '@apackdev/host/fe/testing';
import { expect, it, vi } from 'vitest';
import type { PackFERegistration } from '@apackdev/sdk/fe';
import { createPackFrontends, createShell } from '../../../../src/fe/index.ts';
import { fakeShell, surface, settle } from './fakes.ts';

it.each(['a reconnect', 'the pack runs anew'] as const)('starts the surfaces of a cached module again after %s', async (cause) => {
  const packs = createNativeFrontendTestRegistry();
  const { id: _hostId, ...hostSurface } = surface('host/notes');
  hostSurface.icon = {};
  packs.registerFixture({ id: 'host', features: { notes: { surface: hostSurface } } });
  const { id: _surfaceId, ...definition } = surface('ext/own');
  definition.icon = { render: vi.fn() };
  const registration: PackFERegistration = {
    id: 'ext',
    declarationRevision: 'current',
    features: { own: { surface: definition } },
  };
  const imported = vi.fn(async () => ({ default: registration }));
  const frontends = createPackFrontends(
    {
      importModule: imported,
      styles: { prepare: () => ({ ready: Promise.resolve(), commit() {}, dispose() {} }), remove() {} },
    },
    packs,
  );
  const shell = fakeShell({ surfaces: packs.getRegisteredSurfaces() });
  const entry = {
    registrationId: 'first',
    id: 'ext',
    feEntry: 'runtime/fe.js',
    buildRevision: 'a'.repeat(64),
    declarationRevision: 'current',
    manifest: {
      id: 'ext',
      name: 'Example',
      version: '1.0.0',
      features: {
        own: {
          description: 'Feature declaration fixture.',
          surface: { label: 'ext/own', state: 'src/state.ts', icon: 'Zap', canvas: 'src/canvas.vue' },
        },
      },
    },
  };
  shell.declarations.set('host/notes', {
    ...shell.declarations.get('host/notes')!,
    declaration: packs.surfaceBindings().get('host/notes')!.declaration,
  });
  shell.declarations.set('ext/own', {
    featureRef: 'ext/own' as FeatureRef,
    packId: 'ext',
    origin: 'installed',
    enabled: true,
    declarationRevision: entry.declarationRevision,
    buildRevision: entry.buildRevision,
    declaration: entry.manifest.features.own.surface,
  });
  shell.run(entry);
  const app = createShell({ ...shell.options, packs, packFrontends: frontends }, { ownsLastActiveSurface: false }).start();
  try {
    shell.client.connect();
    await settle();
    app.send({ type: 'SELECT_SURFACE', surface: 'ext/own' });
    const genBefore = app.read()!.data.surfaceGenerations['ext/own'];
    expect(app.readSurface('ext/own')).toBeDefined();

    if (cause === 'a reconnect') shell.client.dropConnection();
    shell.run({ ...entry, registrationId: 'second' });
    expect(app.read()!.data.surfaceGenerations['ext/own']).toBe(genBefore);
    if (cause === 'a reconnect') shell.client.connect();
    await settle();

    expect(shell.client.packClientReady.mock.calls).toEqual([
      ['ext', 'first'],
      ['ext', 'second'],
    ]);
    expect(imported).toHaveBeenCalledTimes(2);
    expect(imported.mock.calls[0]).toEqual(imported.mock.calls[1]);
    expect(shell.notify.error).not.toHaveBeenCalled();
    expect(app.readSurface('ext/own')).toBeDefined();
    expect(app.read()!.data.surfaceGenerations['ext/own']).toBeGreaterThan(genBefore!);
    expect(app.read()!.data.activeSurfaceId).toBe('ext/own');
  } finally {
    app.stop();
    frontends.unload('ext');
  }
});
