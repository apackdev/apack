// The renderer's frontend binding: SDK frontend code reaches the backend and the application actor only through it
import { afterEach, expect, it, vi } from 'vitest';
import type { PackManifest } from '@apackdev/sdk/framework';
import { arrived, mainProcess } from '../transport/main-process.ts';

const main = mainProcess();
Object.assign(window, { electronAPI: main.bridge });

const { bindRendererHost, disposeRendererRuntime, onRendererDispose, rendererClock } = await import('@/runtime');
const { windowCatalog } = await import('@/runtime/catalog');
const { fePacks } = await import('@/runtime/packs');
const { resolveName } = await import('@apackdev/sdk/ids');
const { hostClock, onHostDispose, untypedOpenSurface, frontendRegistrationOf, stepIcon, getDesignated, textEditorExtensionsRegistry } =
  await import('@apackdev/sdk/fe');
const { getReferenceTypeBinding, getReferenceTypeDeclaration } = await import('@apackdev/sdk/fe/references');
const { untypedAsk, untypedTell } = await import('@apackdev/sdk/events');
const { unbindFeHost } = await import('@apackdev/sdk/runtime/internals');

const stateSystem = {
  read: () => ({
    at: 'running.connected',
    data: {
      surfaceIds: ['default-setup/pages', 'default-setup/settings'],
      activeSurfaceId: 'default-setup/pages',
      defaultToggles: { canvas: false },
    },
  }),
  subscribe: () => () => {},
  send: vi.fn(),
};

afterEach(() => {
  disposeRendererRuntime();
  unbindFeHost();
  vi.clearAllMocks();
});

const settingsAddress = resolveName('default-setup/settings');

it("gives the SDK's lookups the packs that the window knows, and the frontends it has loaded", async () => {
  const manifest: PackManifest = {
    id: 'writing',
    name: 'Writing',
    version: '1.0.0',
    features: {
      notebook: {
        description: 'Notes',
        designation: 'notebook',
        references: { types: { note: { category: 'notes', icon: 'Notebook', svgElements: [] } }, categories: {} },
        steps: { note: { label: 'Write a note', icon: 'Notebook', params: { type: 'object', properties: {} } } },
      },
    },
    textEditor: { mentions: {} },
  };
  const Notebook = { render: () => null };
  const mentions = { extensions: {} };
  bindRendererHost(() => stateSystem as never);
  fePacks.registerPackFE(frontendRegistrationOf(manifest, { id: 'writing', icons: { Notebook }, textEditor: { mentions } }));
  const backend = main.connect();
  try {
    windowCatalog.connect().catch(() => {});
    await arrived();
    backend.show('host/packs catalog', { ok: true, value: { packs: [{ manifest, enabled: true }], running: [] }, commit: 0 });
    await arrived();
    expect(getDesignated('notebook')).toBe('writing/notebook');
    expect(getReferenceTypeDeclaration('note')).toMatchObject({ category: 'notes' });
    expect(getReferenceTypeBinding('note')!.binding.icon).toBe(Notebook);
    expect(stepIcon('writing/note')).toBe(Notebook);
    expect(textEditorExtensionsRegistry.getAll()).toEqual([{ packId: 'writing', groupId: 'mentions', binding: mentions }]);
  } finally {
    windowCatalog.disconnect();
    fePacks.unregisterPackFE('writing');
    backend.end();
  }
});

it('binds before the application system exists, naming it when SDK code reaches the system too early', () => {
  // Read by the binding below before it is assigned, which is the case under test, so `const` would not compile.
  // eslint-disable-next-line prefer-const
  let created: typeof stateSystem | undefined;
  bindRendererHost(() => created as never);
  expect(() => untypedOpenSurface(settingsAddress)).toThrow(/isn't created yet/);
  created = stateSystem;
  untypedOpenSurface(settingsAddress);
  expect(stateSystem.send).toHaveBeenCalledWith(
    { ref: 'host/application' },
    { type: 'OPEN_SURFACE', surface: 'default-setup/settings', events: [] },
  );
});

// Whether a ref names a registered surface is the shell's to answer, once pack frontends have loaded; a string that
// isn't a ref at all never reaches it
it('refuses a string that is not a ref, rather than asking the shell to open it', () => {
  bindRendererHost(() => stateSystem as never);
  expect(() => untypedOpenSurface('code')).toThrow(`"code" doesn't name a surface`);
  expect(stateSystem.send).not.toHaveBeenCalled();
});

it("tells and asks the backend over the window's connection", async () => {
  bindRendererHost(() => stateSystem as never);
  const backend = main.connect();
  untypedTell('pack/notes', { type: 'SAVE_NOTE' });
  const count = untypedAsk('pack/notes', 'count');
  await arrived();
  expect(backend.heard.filter((one) => one.includes('pack/notes'))).toEqual(['tell pack/notes SAVE_NOTE', 'ask pack/notes count']);
  backend.asked[0]!.answer({ ok: true, value: 3 });
  expect(await count).toEqual({ ok: true, value: 3 });
});

it('exposes one shared ClockController and runs dispose hooks before closing it with zero waiting timers', () => {
  bindRendererHost(() => stateSystem as never);
  const controller = rendererClock();
  expect(controller).toBeDefined();
  expect(hostClock()).toBe(controller!.clock);

  const order: string[] = [];
  const cancelFirst = hostClock()!.after(60_000, () => {});
  const cancelSecond = hostClock()!.after(60_000, () => {});
  expect(controller!.waiting()).toBe(2);

  onRendererDispose(() => {
    order.push('first');
    cancelFirst();
    // Still open while teardown hooks run: another timer could still cancel cleanly before close
    expect(controller!.waiting()).toBe(0);
  });
  onHostDispose(() => {
    order.push('second');
    cancelSecond();
    expect(controller!.waiting()).toBe(1);
  });

  disposeRendererRuntime();

  expect(order).toEqual(['second', 'first']);
  expect(controller!.waiting()).toBe(0);
  expect(rendererClock()).toBeUndefined();
  expect(() => controller!.clock.after(10, () => {})).toThrowError(/closed/i);

  // Idempotent on repeat teardown
  expect(() => disposeRendererRuntime()).not.toThrow();
});

it('tears down registered hooks before closing the shared clock on window pagehide', () => {
  bindRendererHost(() => stateSystem as never);
  const controller = rendererClock()!;
  const cancel = hostClock()!.after(60_000, () => {});
  let waitingAtCleanup = -1;

  onHostDispose(() => {
    cancel();
    waitingAtCleanup = controller.waiting();
  });

  window.dispatchEvent(new Event('pagehide'));

  expect(waitingAtCleanup).toBe(0);
  expect(controller.waiting()).toBe(0);
  expect(rendererClock()).toBeUndefined();
  expect(() => controller.clock.after(10, () => {})).toThrowError(/closed/i);
});

it('runs remaining dispose hooks and closes the clock even when one hook throws', () => {
  bindRendererHost(() => stateSystem as never);
  const controller = rendererClock()!;
  const cancel = hostClock()!.after(60_000, () => {});
  const secondRan = vi.fn(() => {
    cancel();
  });

  onHostDispose(secondRan);
  onHostDispose(() => {
    throw new Error('boom');
  });

  expect(() => disposeRendererRuntime()).toThrow('boom');
  expect(secondRan).toHaveBeenCalledTimes(1);
  expect(controller.waiting()).toBe(0);
  expect(() => controller.clock.after(10, () => {})).toThrowError(/closed/i);
});

it('keeps the active runtime intact if bindRendererHost is called twice, and still wires pagehide when re-binding after a throwing teardown', () => {
  bindRendererHost(() => stateSystem as never);
  const firstController = rendererClock()!;
  onHostDispose(() => {
    throw new Error('prior teardown failed');
  });

  // Duplicate bind without unbind throws and leaves the first lifecycle running
  expect(() => bindRendererHost(() => stateSystem as never)).toThrow(/already bound/i);
  expect(rendererClock()).toBe(firstController);
  expect(() => firstController.clock.after(10, () => {})()).not.toThrow();

  // After unbinding, re-binding still wires pagehide on the new lifecycle even when the previous teardown throws
  unbindFeHost();
  expect(() => bindRendererHost(() => stateSystem as never)).toThrow('prior teardown failed');
  const secondController = rendererClock()!;
  expect(secondController).not.toBe(firstController);
  expect(() => firstController.clock.after(10, () => {})).toThrowError(/closed/i);

  window.dispatchEvent(new Event('pagehide'));
  expect(() => secondController.clock.after(10, () => {})).toThrowError(/closed/i);
});
