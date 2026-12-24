// Settings as a window has it: the surface with its own state and the window's settings, over a backend that a case lets
// show and answer. The shell around it opens surfaces and remembers what else it was asked.
import { defineComponent, getCurrentInstance, h } from 'vue';
import { system, type System } from '@apackdev/state';
import { HOST, hostManifest, provideHostState, settingsMachine, type PackCatalogUpdate, type WindowCommand } from '@apackdev/host/fe';
import type { PackFERegistration, SurfaceEvent } from '@apackdev/sdk/fe';
import { _appSettingsDefinition as app, type PackManifest, type SettingsCatalog, type SettingsDefinition } from '@apackdev/sdk/framework';
import type { SettingsSnapshot } from '@apackdev/sdk/types';
import { fakePrompts, mount, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import { windowCatalog } from '@/runtime/catalog';
import { fePacks } from '@/runtime/packs';
import { settingsPort, windowSettings } from '@/runtime/settings';
import { windowTransport } from '@/transport';
import { feClient } from '@/transport/client';
import Settings from '@/views/settings/canvas.vue';
import { arrived, mainProcess } from '../../transport/main-process.ts';

// A window has one main process for as long as it lives
const main = mainProcess();
Object.assign(window, { electronAPI: { ...main.bridge, shell: {}, fileUtils: {} } });

type Values = SettingsSnapshot['values'];

/** What the backend shows of the settings: those of the app as it declares them, and those of the packs given */
export function settingsOf(
  { packs = {}, features = {} }: Partial<Pick<SettingsCatalog, 'packs' | 'features'>> = {},
  values: { app?: Partial<Values['app']>; packs?: Values['packs']; features?: Values['features'] } = {},
): SettingsSnapshot {
  return {
    runId: 'this run',
    revision: 0,
    status: 'ready',
    catalog: { revision: 0, app, packs, features },
    values: { packs: {}, features: {}, ...values, app: { ...(app.defaults as unknown as Values['app']), ...values.app } },
  };
}

/** What a pack declares of settings that are texts under these names, each empty unless it is given */
export const textSettings = (title: string, ...names: string[]): SettingsDefinition => ({
  title,
  schema: { type: 'object', properties: Object.fromEntries(names.map((name) => [name, { type: 'string', title: name }])) },
  defaults: {},
});

export interface SettingsWindow {
  backend: ReturnType<typeof main.connect>;
  /** Shows the window these settings from now on, and that the packs that declare them are installed */
  showSettings(snapshot: SettingsSnapshot): Promise<void>;
  /** Ends the connection the settings come over */
  disconnect(): void;
  /** What the shell was asked beside opening a surface */
  askedOfShell: SurfaceEvent[];
  prompts: ReturnType<typeof fakePrompts>;
  /** Draws the surface, as it is where the window shows it */
  draw(): Promise<HTMLElement>;
  close(): Promise<void>;
}

/** Opens a window at its Settings, with the frontends of these packs. Without `settings` it still waits for them */
export async function openSettingsWindow({
  settings,
  packs = [],
  prompts = fakePrompts(),
  commands: windowCommands = [],
}: {
  settings?: SettingsSnapshot;
  packs?: PackFERegistration[];
  prompts?: ReturnType<typeof fakePrompts>;
  /** What the window can be asked for by its keys */
  commands?: readonly WindowCommand[];
} = {}): Promise<SettingsWindow> {
  for (const pack of packs) fePacks.registerPackFE(pack);
  const surfaces = system({
    side: 'window',
    // What surfaces follow, they follow through the client, as the shell has them do: a view that failed says so in its own words
    views: (feature, view, args, updated) =>
      feClient.watchView({ ref: feature, view, args }, (update) =>
        updated(update.ok ? update : { ok: false, failure: { kind: 'failed', message: update.error } }),
      ),
  });
  surfaces.attach(windowTransport);
  surfaces.start(HOST.settings, settingsMachine as never);

  const askedOfShell: SurfaceEvent[] = [];
  const shell = {
    at: 'running.connected',
    data: {
      surfaceIds: fePacks.surfaces().map(({ id }) => id),
      activeSurfaceId: HOST.settings,
      surfaceVisibility: {},
      windowCommands,
      panelSizes: {},
    },
  };
  const stateSystem = {
    read: (of: { ref: string }) => (of.ref === HOST.application ? shell : surfaces.read(of as never)),
    subscribe: surfaces.subscribe,
    send(to: { ref: string }, event: SurfaceEvent & { surface?: string; events?: SurfaceEvent[] }) {
      if (to.ref !== HOST.application) return surfaces.send(to as never, event as never);
      if (event.type !== 'OPEN_SURFACE') return void askedOfShell.push(event);
      for (const each of event.events!) surfaces.send({ ref: event.surface! } as never, each as never);
    },
  } as unknown as System;
  startFeTestRuntime({ stateSystem, settings: settingsPort, prompts, packs: fePacks, client: feClient });

  const backend = main.connect();
  // They end with the window when a case shows no settings
  for (const followed of [windowCatalog, windowSettings]) followed.connect().catch(() => {});
  await arrived();
  const showSettings = async (snapshot: SettingsSnapshot) => {
    const { packs, features } = snapshot.catalog;
    const declaring = new Set([...Object.keys(packs), ...Object.keys(features).map((ref) => ref.split('/')[0]!)]);
    const featuresOf = (id: string) =>
      Object.entries(features).flatMap(([ref, { title }]) => {
        const [packId, featureId] = ref.split('/') as [string, string];
        return packId === id ? [[featureId, { description: `What ${title} is for` }]] : [];
      });
    const manifests = [
      hostManifest,
      ...[...declaring].map((id): PackManifest => ({ id, name: id, version: '1.0.0', features: Object.fromEntries(featuresOf(id)) })),
    ];
    const value: PackCatalogUpdate = { packs: manifests.map((manifest) => ({ manifest, enabled: true })), running: [] };
    backend.show(`${HOST.packs} catalog`, { ok: true, value, commit: 0 });
    backend.show(`${HOST.settings} snapshot`, { ok: true, value: { snapshot }, commit: 0 });
    await arrived();
  };
  if (settings) await showSettings(settings);
  const disconnect = () => {
    windowSettings.disconnect();
    windowCatalog.disconnect();
  };

  return {
    backend,
    showSettings,
    disconnect,
    askedOfShell,
    prompts,
    draw: () =>
      mount(
        defineComponent(() => {
          provideHostState(getCurrentInstance()!.appContext.app, stateSystem);
          return () => h(Settings);
        }),
      ),
    async close() {
      unmountAll();
      surfaces.stop();
      disconnect();
      stopFeTestRuntime();
      for (const { id } of packs) fePacks.unregisterPackFE(id);
      backend.end();
      await arrived();
    },
  };
}
