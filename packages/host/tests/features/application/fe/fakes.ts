// The shell's I/O, faked for its specs: a client to no API that the test plays the connection of, the packs the test says
// the backend runs, pack frontends the test loads, settings and storage kept in memory, and records of what the shell
// reported to the user
import { vi } from 'vitest';
import { state } from '@apackdev/state';
import type { FeatureRef } from '@apackdev/sdk/define';
import type { FeatureOffers } from '../../../../src/packs/offers.ts';
import type { DeclaredSurface } from '../../../../src/fe/surface-selection.ts';
import type { SurfaceFrontendBinding } from '../../../../src/fe/pack-store.ts';
import type { Message } from '@apackdev/sdk/events';
import type { Surface, ShellPanelSizes } from '@apackdev/sdk/fe';
import { fakeSettings } from '@apackdev/sdk/testing';
import type { LoadedPackEntry, ShellClient, ShellConnection, ShellFailure, ShellOptions } from '../../../../src/fe/index.ts';

/** A surface with an empty `@apackdev/state` state */
export function surface(id: string): Surface {
  return { id, label: id, icon: 'Zap', state: state<{}, never>()({}), canvas: {} } as unknown as Surface;
}

export function fakeClient() {
  let connection: ShellConnection | undefined;
  /** The connection the shell subscribed with; throws when it hasn't subscribed (or unsubscribed) */
  const current = (): ShellConnection => {
    if (!connection) throw new Error('The shell has no subscription to the fake client');
    return connection;
  };
  const mocks = {
    entityExists: vi.fn<ShellClient['entityExists']>(() => Promise.resolve(true)),
    tell: vi.fn<ShellClient['tell']>(),
    ask: vi.fn<ShellClient['ask']>(() => () => {}),
    packClientReady: vi.fn<(packId: string, registrationId: string) => Promise<void>>(() => Promise.resolve()),
    describeConnection: vi.fn<() => Promise<string>>(() => Promise.resolve('')),
    watchView: vi.fn<ShellClient['watchView']>(() => () => {}),
  };
  const client: ShellClient = {
    ...mocks,
    subscribe: (next) => {
      connection = next;
      return () => {
        if (connection === next) connection = undefined;
      };
    },
  };
  return {
    client,
    ...mocks,
    /** This window's subscription is established */
    connect: () => current().onConnected(),
    /** The socket dropped */
    dropConnection: () => current().onDisconnected(),
    /** A backend system sent a surface `message` */
    receive: (message: Message) => current().onMessage(message),
    /** The backend failed for good */
    fail: (error: ShellFailure) => current().onFailed(error),
  };
}

/**
 * The shell's options over fakes, starting with `surfaces` registered (the first is the default, unless one is given, or
 * `null` for none). `welcome` is the letter a pack brings for a new person, asked for each time the shell looks for it
 */
export function fakeShell(start: {
  surfaces: Surface[];
  defaultSurface?: Surface | null;
  designations?: Record<string, FeatureRef>;
  /** Whether the window knows the packs by now, without which it opens no surface but the app's own. Else it does once it connects */
  status?: 'loading' | 'ready';
  welcome?: () => object | undefined;
}) {
  const client = fakeClient();
  const packFrontends = {
    load: vi.fn<(pack: { id: string }) => Promise<Surface[] | null>>(() => Promise.resolve(null)),
    unload: vi.fn<(packId: string) => void>(),
  };
  const notify = {
    error: vi.fn<(title: string, detail?: string) => void>(),
    errorPage: vi.fn<(title: string, detail: ShellFailure) => void>(),
    clearErrorPage: vi.fn<(title: string) => void>(),
  };
  let savedSizes: ShellPanelSizes | undefined;
  const storage = {
    loadPanelSizes: () => savedSizes,
    savePanelSizes: vi.fn((sizes: ShellPanelSizes) => {
      savedSizes = sizes;
    }),
  };
  const declarations = new Map<string, DeclaredSurface>();
  const bindings = new Map<string, SurfaceFrontendBinding>();
  const declare = (value: Surface) => {
    if (declarations.has(value.id)) return;
    declarations.set(value.id, {
      featureRef: value.id as FeatureRef,
      packId: value.id.split('/')[0]!,
      enabled: true,
      description: `What ${value.id} is for`,
      declaration: {
        label: value.label,
        icon: 'Zap',
        ...(value.id === (start.defaultSurface === undefined ? start.surfaces[0] : start.defaultSurface)?.id && { default: true }),
      },
    });
  };
  const accept = (value: Surface) => {
    declare(value);
    bindings.set(value.id, { packId: declarations.get(value.id)!.packId, binding: value });
  };
  start.surfaces.forEach(accept);
  const catalogListeners = new Set<() => void>();
  let running: LoadedPackEntry[] = [];
  let offers: FeatureOffers[] = [];
  const catalog = {
    status: vi.fn<() => 'loading' | 'ready' | 'disconnected'>(() => start.status ?? 'loading'),
    surfaces: () => [...declarations.values()],
    offers: () => offers,
    running: () => running,
    subscribe(listener: () => void) {
      catalogListeners.add(listener);
      return () => {
        catalogListeners.delete(listener);
      };
    },
  };
  const publishCatalog = () => {
    for (const listener of catalogListeners) listener();
  };
  const settings = fakeSettings();
  const settingsListeners = new Set<(ref: FeatureRef, value: unknown) => void>();
  const options: ShellOptions = {
    packs: {
      surfaces: () => [...bindings.values()].map(({ binding }) => binding),
      appExtension: (slot) => (slot === 'welcome' ? (start.welcome ?? (() => ({})))() : undefined),
      surfaceBindings: () => bindings,
      designation: (role) => start.designations?.[role],
    },
    catalog,
    client: client.client,
    settings: {
      port: settings,
      onFeatureChanged(listener) {
        settingsListeners.add(listener);
        return () => {
          settingsListeners.delete(listener);
        };
      },
    },
    packFrontends: {
      async load(pack) {
        const surfaces = await packFrontends.load(pack);
        surfaces?.forEach(accept);
        return surfaces;
      },
      unload(id) {
        packFrontends.unload(id);
        for (const [ref, binding] of bindings) if (binding.packId === id) bindings.delete(ref);
      },
    },
    storage,
    notify,
  };
  return {
    options,
    client: {
      ...client,
      /** This window is connected: it holds what the backend runs, and then the shell is told */
      connect() {
        catalog.status.mockReturnValue('ready');
        publishCatalog();
        client.connect();
      },
      dropConnection() {
        catalog.status.mockReturnValue('disconnected');
        publishCatalog();
        client.dropConnection();
      },
    },
    /**
     * The backend runs these packs: a connected window hears of it at once, any other as it connects. A test gives only
     * the fields of a pack the shell reads
     */
    run(...packs: Array<Partial<LoadedPackEntry> & { id: string }>) {
      running = packs.map((pack) => ({ registrationId: 'runtime', ...pack }) as LoadedPackEntry);
      if (catalog.status() === 'ready') publishCatalog();
    },
    /** The packs that run offer the window this, and nothing else any more. A test gives only what it is about */
    offer(...next: Array<Partial<Omit<FeatureOffers, 'ref'>> & { ref: string }>) {
      offers = next.map((offer) => ({
        label: offer.ref,
        palette: [],
        isSearched: false,
        hasAttention: false,
        ...offer,
        ref: offer.ref as FeatureRef,
      }));
      publishCatalog();
    },
    settings,
    /** The settings of the feature at `ref` changed */
    changeFeature(ref: string, value: unknown) {
      for (const listener of settingsListeners) listener(ref as FeatureRef, value);
    },
    packFrontends,
    notify,
    storage,
    declarations,
    bindings,
    catalog,
    catalogListeners,
    /** Has a pack declare a surface, which its frontend has yet to bring */
    declareSurface: declare,
    acceptSurface: accept,
    publishCatalog,
  };
}

/** Lets the loader's frontend loads settle across macrotask turns */
export const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
