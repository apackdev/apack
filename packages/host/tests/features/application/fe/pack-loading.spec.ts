// The shell loads the frontends of the packs the backend runs: those this window hasn't, those that run anew, and all of
// them again after a reconnect. Each is announced once it is accepted, so its systems send startup data.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Surface } from '@apackdev/sdk/fe';
import { createShell, type ShellRuntime } from '../../../../src/fe/index.ts';
import { fakeShell, surface, settle } from './fakes.ts';

let app: ShellRuntime;
let warn: ReturnType<typeof vi.spyOn>;
let run: ReturnType<typeof fakeShell>['run'];
let connect: () => void;
let dropConnection: () => void;
let packClientReady: ReturnType<typeof fakeShell>['client']['packClientReady'];
let loadPackFrontend: ReturnType<typeof fakeShell>['packFrontends']['load'];
let unloadPackFrontend: ReturnType<typeof fakeShell>['packFrontends']['unload'];
let toastError: ReturnType<typeof fakeShell>['notify']['error'];

beforeEach(() => {
  const shell = fakeShell({ surfaces: [surface('notes')] });
  ({ run } = shell);
  ({ connect, dropConnection, packClientReady } = shell.client);
  ({ load: loadPackFrontend, unload: unloadPackFrontend } = shell.packFrontends);
  toastError = shell.notify.error;
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  app = createShell(shell.options, { ownsLastActiveSurface: false }).start();
});

afterEach(() => {
  app.stop();
  warn.mockRestore();
});

/** The next load, held until the test answers it */
function holdLoad() {
  let release!: (surfaces: Surface[]) => void;
  let refuse!: (error: Error) => void;
  loadPackFrontend.mockReturnValueOnce(
    new Promise<Surface[]>((resolve, reject) => {
      release = resolve;
      refuse = reject;
    }),
  );
  return { release: (surfaces: Surface[]) => release(surfaces), refuse: (error: Error) => refuse(error) };
}

const data = () => app.read()!.data;

describe('loading the frontends of the packs that run', () => {
  // Every pack's frontend is loaded the same way, the one the app ships included: nothing here reads which
  // kind of pack it is. What was sent while the window was gone never reached its surfaces, so they all start again.
  it('loads every pack frontend again on reconnect, whoever ships it', async () => {
    run({ id: 'default-setup' }, { id: 'ext' });
    // A surface's id is its feature's ref, so two packs cannot contribute the same one
    loadPackFrontend.mockImplementation((pack: { id: string }) => Promise.resolve([surface(`${pack.id}/own`)]));

    connect();
    await settle();

    expect(loadPackFrontend.mock.calls.map(([pack]) => pack.id)).toEqual(['default-setup', 'ext']);

    dropConnection();
    connect();
    await settle();

    expect(loadPackFrontend).toHaveBeenCalledTimes(4);
    expect(unloadPackFrontend).not.toHaveBeenCalled();
    expect(data().surfaceIds).toEqual(expect.arrayContaining(['default-setup/own', 'ext/own']));
  });

  it('loads a pack that starts while another is loading', async () => {
    run({ id: 'ext' });
    const first = holdLoad();
    connect();
    await settle();

    loadPackFrontend.mockImplementation(async (pack) => [surface(`${pack.id}/own`)]);
    run({ id: 'ext' }, { id: 'installed' });
    first.release([surface('ext/own')]);
    await settle();

    expect(loadPackFrontend.mock.calls.map(([pack]) => pack.id)).toEqual(['ext', 'installed']);
    expect(data().surfaceIds).toEqual(expect.arrayContaining(['ext/own', 'installed/own']));
  });

  it('drops the result of a load for a pack that stopped meanwhile, and what the load registered with it', async () => {
    run({ id: 'ext' });
    const load = holdLoad();
    connect();
    await settle();

    run();
    load.release([surface('ext/own')]);
    await settle();

    expect(data().surfaceIds).toEqual(['notes']);
    expect(data().acceptedPackRuntimes).toEqual({});
    expect(app.readSurface('ext/own')).toBeUndefined();
    expect(packClientReady).not.toHaveBeenCalled();
    expect(unloadPackFrontend).toHaveBeenCalledWith('ext');

    // Nothing lingers: the pack loads when it's installed once more
    loadPackFrontend.mockResolvedValue([surface('ext/own')]);
    run({ id: 'ext' });
    await settle();
    expect(app.readSurface('ext/own')).toBeDefined();
  });

  it('takes the surfaces of a pack that stops out, opening another in place of the one the user had open', async () => {
    run({ id: 'ext' });
    loadPackFrontend.mockResolvedValue([surface('ext/own')]);
    connect();
    await settle();
    app.send({ type: 'SELECT_SURFACE', surface: 'ext/own' });

    run();
    await settle();

    expect(unloadPackFrontend.mock.calls).toEqual([['ext']]);
    expect(app.readSurface('ext/own')).toBeUndefined();
    expect(data().activeSurfaceId).toBe('notes');
    expect(data().acceptedPackRuntimes).toEqual({});
  });

  it('keeps loading the other packs when one throws, and reports that pack', async () => {
    run({ id: 'bad' }, { id: 'good' });
    loadPackFrontend.mockImplementation(async (pack) => {
      if (pack.id === 'bad') throw new Error('styles blew up');
      return [surface('good/own')];
    });

    connect();
    await settle();

    expect(data().packsWithFrontend).toEqual(['good']);
    expect(app.readSurface('good/own')).toBeDefined();
    expect(data().acceptedPackRuntimes).toEqual({ 'good': 'runtime' });
    expect(packClientReady.mock.calls).toEqual([['good', 'runtime']]);
    expect(toastError).toHaveBeenCalledExactlyOnceWith("Couldn't load bad", 'styles blew up');
  });

  it('tries a failed frontend again with the next load, announced only once it is accepted', async () => {
    run({ id: 'ext' });
    loadPackFrontend.mockRejectedValueOnce(new Error('temporary import failure'));
    loadPackFrontend.mockResolvedValue([surface('ext/own')]);
    connect();
    await settle();
    expect(data().acceptedPackRuntimes).toEqual({});
    expect(packClientReady).not.toHaveBeenCalled();
    app.send({ type: 'LOAD_PACK_FRONTENDS' });
    await settle();
    expect(loadPackFrontend).toHaveBeenCalledTimes(2);
    expect(data().acceptedPackRuntimes).toEqual({ 'ext': 'runtime' });
    expect(packClientReady).toHaveBeenCalledWith('ext', 'runtime');
  });

  it('loads a styles-only pack without announcing a frontend it has none of', async () => {
    run({ id: 'styles-only', feStyles: 'runtime/fe.css' });
    loadPackFrontend.mockResolvedValue(null);

    connect();
    await settle();

    expect(data().acceptedPackRuntimes).toEqual({ 'styles-only': 'runtime' });
    // It has no systems waiting on a frontend, so it's neither merged nor announced
    expect(data().packsWithFrontend).toEqual([]);
    expect(packClientReady).not.toHaveBeenCalled();

    dropConnection();
    connect();
    await settle();

    expect(loadPackFrontend).toHaveBeenCalledTimes(2);
    expect(unloadPackFrontend).not.toHaveBeenCalled();
  });
});

describe('a pack that runs anew', () => {
  it('has its frontend loaded again, and no other', async () => {
    run({ id: 'ext', registrationId: 'first' }, { id: 'other', registrationId: 'unchanged' });
    loadPackFrontend.mockImplementation((pack) => Promise.resolve([surface(`${pack.id}/own`)]));
    connect();
    await settle();
    app.send({ type: 'SELECT_SURFACE', surface: 'other/own' });
    const { 'other/own': otherGen, 'ext/own': previousGen } = data().surfaceGenerations;
    loadPackFrontend.mockClear();
    packClientReady.mockClear();

    run({ id: 'ext', registrationId: 'second' }, { id: 'other', registrationId: 'unchanged' });
    await settle();

    expect(loadPackFrontend.mock.calls.map(([pack]) => pack.id)).toEqual(['ext']);
    expect(data().surfaceGenerations['other/own']).toBe(otherGen);
    expect(app.readSurface('ext/own')).toBeDefined();
    expect(data().surfaceGenerations['ext/own']).toBeGreaterThan(previousGen!);
    expect(data().activeSurfaceId).toBe('other/own');
    expect(data().acceptedPackRuntimes).toEqual({ ext: 'second', other: 'unchanged' });
    expect(packClientReady.mock.calls).toEqual([['ext', 'second']]);
    expect(unloadPackFrontend).not.toHaveBeenCalled();
  });

  it('is left as it is when the packs are published with nothing about it changed', async () => {
    run({ id: 'ext' });
    loadPackFrontend.mockResolvedValue([surface('ext/own')]);
    connect();
    await settle();
    const previousGen = data().surfaceGenerations['ext/own'];

    run({ id: 'ext' });
    await settle();

    expect(data().surfaceGenerations['ext/own']).toBe(previousGen);
    expect(loadPackFrontend).toHaveBeenCalledOnce();
    expect(unloadPackFrontend).not.toHaveBeenCalled();
  });

  it('is loaded as it last ran when it does so while its frontend loads', async () => {
    run({ id: 'ext', registrationId: 'first' });
    const load = holdLoad();
    loadPackFrontend.mockResolvedValue([surface('ext/own')]);
    connect();
    await settle();

    run({ id: 'ext', registrationId: 'second' });
    expect(data().packLoadQueued).toBe(true);
    load.release([surface('ext/own')]);
    await settle();

    expect(loadPackFrontend).toHaveBeenCalledTimes(2);
    expect(data().acceptedPackRuntimes).toEqual({ ext: 'second' });
    // The build it stopped running was never this window's
    expect(packClientReady.mock.calls).toEqual([['ext', 'second']]);
  });

  it('is loaded again by a run queued while its refusal was handled', async () => {
    run({ id: 'ext', registrationId: 'first' });
    loadPackFrontend.mockResolvedValueOnce([surface('ext/own')]);
    connect();
    await settle();
    const load = holdLoad();
    loadPackFrontend.mockResolvedValueOnce([surface('ext/own')]);
    run({ id: 'ext', registrationId: 'second' });
    await settle();
    // Queued behind the run whose candidate is about to be refused
    app.send({ type: 'LOAD_PACK_FRONTENDS' });
    load.refuse(new Error('candidate refused'));
    await settle();
    expect(data().acceptedPackRuntimes).toEqual({ ext: 'second' });
    expect(app.readSurface('ext/own')).toBeDefined();
    expect(unloadPackFrontend.mock.calls).toEqual([['ext']]);
  });

  it('has its previous frontend unloaded when the new one is refused, and is loaded by the next run', async () => {
    run({ id: 'ext', registrationId: 'first' });
    loadPackFrontend.mockResolvedValue([surface('ext/own')]);
    connect();
    await settle();
    loadPackFrontend.mockRejectedValueOnce(new Error('candidate refused'));
    run({ id: 'ext', registrationId: 'second' });
    await settle();
    expect(app.readSurface('ext/own')).toBeUndefined();
    expect(data().acceptedPackRuntimes).toEqual({});
    app.send({ type: 'LOAD_PACK_FRONTENDS' });
    await settle();
    expect(loadPackFrontend).toHaveBeenCalledTimes(3);
    expect(data().acceptedPackRuntimes).toEqual({ ext: 'second' });
    expect(packClientReady.mock.calls).toEqual([
      ['ext', 'first'],
      ['ext', 'second'],
    ]);
  });
});

describe('a lost connection', () => {
  it('discards what it was loading when the next one has loaded it', async () => {
    run({ id: 'ext' });
    const load = holdLoad();
    loadPackFrontend.mockResolvedValue([surface('ext/new')]);
    connect();
    await settle();
    dropConnection();
    connect();
    await settle();
    expect(loadPackFrontend).toHaveBeenCalledTimes(2);
    expect(packClientReady.mock.calls).toEqual([['ext', 'runtime']]);
    load.release([surface('ext/stale')]);
    await settle();
    expect(unloadPackFrontend).not.toHaveBeenCalled();
    expect(loadPackFrontend).toHaveBeenCalledTimes(2);
    expect(app.readSurface('ext/stale')).toBeUndefined();
    expect(app.readSurface('ext/new')).toBeDefined();
    expect(packClientReady.mock.calls).toEqual([['ext', 'runtime']]);
  });

  it('keeps the surface the user has open, replaced once its frontend is loaded again', async () => {
    run({ id: 'ext' });
    loadPackFrontend.mockResolvedValue([surface('ext/own')]);
    connect();
    await settle();
    app.send({ type: 'SELECT_SURFACE', surface: 'ext/own' });
    const previousGen = data().surfaceGenerations['ext/own'];
    dropConnection();
    expect(data().surfaceGenerations['ext/own']).toBe(previousGen);
    expect(data().activeSurfaceId).toBe('ext/own');
    expect(data().pendingSurfaceId).toBeNull();
    connect();
    await settle();
    expect(data().activeSurfaceId).toBe('ext/own');
    expect(app.readSurface('ext/own')).toBeDefined();
    expect(data().surfaceGenerations['ext/own']).toBeGreaterThan(previousGen!);
  });

  it('loads nothing until there is another', async () => {
    run({ id: 'ext' });
    const load = holdLoad();
    connect();
    await settle();
    app.send({ type: 'LOAD_PACK_FRONTENDS' });
    dropConnection();
    load.release([surface('ext/stale')]);
    await settle();
    app.send({ type: 'LOAD_PACK_FRONTENDS' });
    await settle();
    expect(loadPackFrontend).toHaveBeenCalledTimes(1);
    expect(app.readSurface('ext/stale')).toBeUndefined();
    expect(data().packLoadRunning).toBe(false);
    expect(packClientReady).not.toHaveBeenCalled();
  });

  it('keeps a frontend while its replacement loads, and unloads it when that is refused', async () => {
    run({ id: 'ext' });
    loadPackFrontend.mockResolvedValueOnce([surface('ext/own')]);
    connect();
    await settle();
    app.send({ type: 'SELECT_SURFACE', surface: 'ext/own' });
    const previousGen = data().surfaceGenerations['ext/own'];
    const load = holdLoad();
    packClientReady.mockClear();
    dropConnection();
    connect();
    await settle();
    expect(data().surfaceGenerations['ext/own']).toBe(previousGen);
    expect(packClientReady).not.toHaveBeenCalled();
    load.refuse(new Error('candidate refused'));
    await settle();
    // Kept, it would never be announced ready on this connection
    expect(app.readSurface('ext/own')).toBeUndefined();
    expect(data().activeSurfaceId).toBe('notes');
    expect(data().acceptedPackRuntimes).toEqual({});
    expect(unloadPackFrontend.mock.calls).toEqual([['ext']]);
    expect(packClientReady).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith("Couldn't load ext", "candidate refused\nIts views aren't available until it loads.");
    loadPackFrontend.mockResolvedValueOnce([surface('ext/own')]);
    app.send({ type: 'LOAD_PACK_FRONTENDS' });
    await settle();
    expect(app.readSurface('ext/own')).toBeDefined();
    expect(packClientReady).toHaveBeenCalledWith('ext', 'runtime');
  });

  it('removes a pack that stopped meanwhile only once the next one says it did', async () => {
    run({ id: 'ext' });
    loadPackFrontend.mockResolvedValue([surface('ext/own')]);
    connect();
    await settle();
    app.send({ type: 'SELECT_SURFACE', surface: 'ext/own' });
    dropConnection();
    run();
    expect(app.readSurface('ext/own')).toBeDefined();
    connect();
    await settle();
    expect(unloadPackFrontend.mock.calls).toEqual([['ext']]);
    expect(app.readSurface('ext/own')).toBeUndefined();
    expect(data().activeSurfaceId).toBe('notes');
    expect(data().acceptedPackRuntimes).toEqual({});
  });

  it('takes out the surfaces of a pack that no longer has a frontend', async () => {
    run({ id: 'ext' });
    loadPackFrontend.mockResolvedValueOnce([surface('ext/own'), surface('ext/removed')]);
    connect();
    await settle();
    app.send({ type: 'SELECT_SURFACE', surface: 'ext/own' });
    loadPackFrontend.mockResolvedValueOnce(null);
    packClientReady.mockClear();
    dropConnection();
    connect();
    await settle();
    expect(app.readSurface('ext/own')).toBeUndefined();
    expect(app.readSurface('ext/removed')).toBeUndefined();
    expect(data().surfaceIds).toEqual(['notes']);
    expect(data().activeSurfaceId).toBe('notes');
    expect(data().packsWithFrontend).toEqual([]);
    expect(data().acceptedPackRuntimes).toEqual({ 'ext': 'runtime' });
    expect(packClientReady).not.toHaveBeenCalled();
    expect(unloadPackFrontend).not.toHaveBeenCalled();
  });

  it('is followed by new surfaces in the tabs’ order and visibility, one actor each', async () => {
    run({ id: 'ext' }, { id: 'other' });
    loadPackFrontend.mockImplementation((pack) => Promise.resolve([surface(`${pack.id}/own`)]));
    connect();
    await settle();
    app.send({ type: 'SELECT_SURFACE', surface: 'ext/own' });
    app.send({ type: 'SURFACE_VISIBILITY_UPDATED', surfaceVisibility: { 'ext/own': false } });
    const previousGen = data().surfaceGenerations['ext/own'];
    const order = [...data().surfaceIds];
    const replacement = { ...surface('ext/own'), label: 'Updated' };
    loadPackFrontend.mockImplementation((pack) => Promise.resolve(pack.id === 'ext' ? [replacement] : [surface('other/own')]));
    dropConnection();
    connect();
    await settle();
    expect(app.readSurface('ext/own')).toBeDefined();
    expect(data().surfaceGenerations['ext/own']).toBeGreaterThan(previousGen!);
    expect(app.surface(data().activeSurfaceId)).toBe(replacement);
    expect(data().surfaceIds).toEqual(order);
    expect(data().surfaceVisibility).toEqual({ 'ext/own': false });
    expect(unloadPackFrontend).not.toHaveBeenCalled();
  });
});
