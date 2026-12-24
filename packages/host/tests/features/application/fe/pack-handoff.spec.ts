import { testPack } from '@apackdev/host/testing';
import { state } from '@apackdev/state';
import { expect, it, vi } from 'vitest';
import { createFePackRegistry, createPackFrontends, createShell } from '../../../../src/fe/index.ts';
import { declaredSurfaces } from '../../../../src/fe/surface-selection.ts';
import { fakeShell, surface, settle } from './fakes.ts';

it.each(['a reconnect', 'the pack runs anew'] as const)('starts the surfaces of a cached module again after %s', async (cause) => {
  const { manifest } = testPack({
    id: 'ext',
    features: { own: { surface: { label: 'Own', icon: 'Zap', state: './state.ts', canvas: './canvas.vue' } } },
  });
  const module = { default: { id: 'ext', icons: { Zap: {} }, features: { own: { surface: { state: state()({}), canvas: {} } } } } };
  const imported = vi.fn(async (_url: string) => module);
  const packs = createFePackRegistry();
  const { id: _hostId, ...hostSurface } = surface('host/notes');
  packs.registerPackFE({ id: 'host', features: { notes: { surface: hostSurface } } });
  const frontends = createPackFrontends(
    {
      importModule: imported,
      styles: { prepare: () => ({ ready: Promise.resolve(), commit() {}, dispose() {} }), remove() {} },
    },
    packs,
  );
  const shell = fakeShell({ surfaces: packs.surfaces() });
  const entry = { id: 'ext', registrationId: 'first', manifest, feEntry: 'runtime/fe.js', buildRevision: 'one' };
  const [own] = declaredSurfaces([{ manifest, enabled: true, build: 'one' }]);
  shell.declarations.set(own.featureRef, own);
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
