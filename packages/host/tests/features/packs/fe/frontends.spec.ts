// Loading a pack's frontend: where its files are, what of it is registered and when, and what is left when it can't be. The
// window's part, the import and the stylesheet, is played here
import { state } from '@apackdev/state';
import { testPack } from '@apackdev/host/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFePackRegistry, createPackFrontends, type FePackRegistry, type LoadedPackEntry } from '../../../../src/fe/index.ts';

const { manifest } = testPack({
  id: 'mine',
  features: { notes: { surface: { label: 'Notes', icon: 'File', state: './state.ts', canvas: './canvas.vue' } } },
});
/** What the entry of the build exports */
const frontend = { id: 'mine', icons: { File: {} }, features: { notes: { surface: { state: state()({}), canvas: {} } } } };
const pack = {
  id: 'mine',
  manifest,
  registrationId: 'run-one',
  buildRevision: 'one',
  feEntry: 'runtime/fe.js',
  feStyles: 'runtime/fe.css',
} satisfies LoadedPackEntry;
const next = { ...pack, buildRevision: 'two', registrationId: 'run-two' };
const at = (build: string, file = 'fe.js') => `pack://mine/builds/${build}/runtime/${file}`;

let modules: Record<string, unknown>;
let imported: string[];
/** The stylesheets the window has applied, and what becomes of each that is on its way */
let applied: string[];
let arrival: Promise<void>;
let packs: FePackRegistry;
let frontends: ReturnType<typeof createPackFrontends>;
const io = {
  async importModule(url: string) {
    imported.push(url);
    if (!(url in modules)) throw new Error(`Failed to fetch ${url}`);
    return { default: modules[url] };
  },
  styles: {
    prepare(_packId: string, href: string) {
      let isApplied = false;
      return {
        ready: arrival,
        commit() {
          isApplied = true;
          applied.push(href);
        },
        dispose() {
          if (isApplied) applied.splice(applied.indexOf(href), 1);
        },
      };
    },
    remove: () => void (applied = []),
  },
};
/** The build whose frontend is registered */
const registered = () => packs.frontendIdentity('mine')?.build;

beforeEach(() => {
  modules = { [at('one')]: frontend, [at('two')]: frontend };
  imported = [];
  applied = [];
  arrival = Promise.resolve();
  packs = createFePackRegistry();
  frontends = createPackFrontends(io, packs);
});

it("is of the build that runs: imported and styled from its folder, so that no other build's file is in a cache for it", async () => {
  const surfaces = await frontends.load(pack);
  expect(surfaces?.map(({ id, label }) => [id, label])).toEqual([['mine/notes', 'Notes']]);
  expect(imported).toEqual([at('one')]);
  expect(applied).toEqual([at('one', 'fe.css')]);
  expect(packs.frontendIdentity('mine')).toEqual({ build: 'one', registrationId: 'run-one' });

  // As a reconnect does
  await frontends.load(pack);
  expect(applied).toEqual([at('one', 'fe.css')]);

  frontends.unload('mine');
  expect([registered(), applied]).toEqual([undefined, []]);
});

it('has its new styles by the time its new code is there, and the old no longer', async () => {
  await frontends.load(pack);
  const seen: unknown[] = [];
  packs.onChanged(() => seen.push([registered(), ...applied]));
  await frontends.load(next);
  expect(seen).toEqual([['two', at('two', 'fe.css')]]);
});

it('is taken away when the build that runs has none', async () => {
  await frontends.load(pack);
  const { feEntry: _entry, feStyles: _styles, ...withoutFrontend } = next;
  expect(await frontends.load(withoutFrontend)).toBeNull();
  expect([registered(), applied]).toEqual([undefined, []]);
});

describe('one that can’t be loaded leaves the one before as it was', () => {
  beforeEach(async () => {
    await frontends.load(pack);
  });
  const isAsBefore = () => expect([registered(), applied]).toEqual(['one', [at('one', 'fe.css')]]);

  it('for want of its entry, and the log says which', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    modules = {};
    await expect(frontends.load(next)).rejects.toThrow('Failed to fetch');
    // The harness fails a pack that is under test on this text
    expect(error).toHaveBeenCalledWith(`[pack-loader] Failed to load FE entry ${at('two')}:`, expect.any(Error));
    isAsBefore();
  });

  it.each<[string, unknown, string]>([
    ['an entry that exports no frontend', undefined, "isn't a pack's frontend"],
    ['an entry without the code of what the pack says it has', { id: 'mine', icons: { File: {} } }, 'notes'],
  ])('for %s', async (_what, exported, message) => {
    modules[at('two')] = exported;
    await expect(frontends.load(next)).rejects.toThrow(message);
    isAsBefore();
  });

  it('for want of its styles', async () => {
    arrival = Promise.reject(new Error('No such styles'));
    await expect(frontends.load(next)).rejects.toThrow('No such styles');
    isAsBefore();
  });
});

it.each(['unload', 'abort'] as const)('is not registered when it arrives after an %s', async (action) => {
  let arrive!: () => void;
  const late = createPackFrontends(
    { ...io, importModule: () => new Promise((resolve) => (arrive = () => resolve({ default: frontend }))) },
    packs,
  );
  const controller = new AbortController();
  const loading = expect(late.load(pack, controller.signal)).rejects.toThrow('canceled');
  if (action === 'unload') late.unload('mine');
  else controller.abort();
  arrive();
  await loading;
  expect([registered(), applied]).toEqual([undefined, []]);
});

describe('one that is served from its source', () => {
  it('by `apack pack dev` is imported from there, which brings its styles, and never from the installed build', async () => {
    const served = { ...pack, developmentBaseUrl: 'http://localhost:5199' };
    modules['http://localhost:5199/runtime/fe.js'] = frontend;
    await frontends.load(served);
    expect([registered(), applied]).toEqual(['one', []]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    delete modules['http://localhost:5199/runtime/fe.js'];
    await expect(frontends.load(served)).rejects.toThrow('Failed to fetch');
    expect(imported).toEqual(['http://localhost:5199/runtime/fe.js', 'http://localhost:5199/runtime/fe.js']);
  });

  it("by the app's own dev server is taken from it", async () => {
    const fromSource = createPackFrontends({ ...io, devFrontends: { mine: async () => ({ default: frontend }) } }, packs);
    await fromSource.load(pack);
    expect([registered(), imported, applied]).toEqual(['one', [], []]);
  });
});
