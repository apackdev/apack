// The host's `@apackdev/state` network: flat, concrete `HostNet` and `hostState = forNet<HostNet>(resolve)`.
//
// Its own features by their bare names, resolved against `HOST_PACK_ID`, and role-addressed peers for what the packs do
// (`role:brain`, `role:code`).
import { forNet } from '@apackdev/state';
import type { HostSurfaceEvents, HostSystemEvents, Message, _Asker } from '@apackdev/sdk/events';
import type { SurfaceEvent } from '@apackdev/sdk/fe';
import type { HelpCatalog } from '@apackdev/sdk/framework';
import { HOST_PACK_ID, resolveName } from '@apackdev/sdk/ids';
import type { SecretsSnapshot } from '@apackdev/sdk/services';
import type { ActivatePackEvent, PackChangedEvent, ReloadPackEvent, TeardownPackEvent } from './bus/bus.ts';
import type { ShellFailure } from './fe/client.ts';
import type { ApplicationAsks } from './features/application/asks.ts';
import type { Uses } from './features/application/uses.ts';
import type { ApplicationClientEvent } from './features/event-contracts.ts';
import type { DeclaredPacksView, PackListView, PacksAsks } from './features/packs/asks.ts';
import type { SecretsAsks } from './features/secrets/asks.ts';
import type { SettingsAsks, SettingsView } from './features/settings/asks.ts';
import type { DslDefinitions } from './packs/catalog-types.ts';

/** Flat, concrete network for host states — zero mapped-type intersections for O(1) TS lookup. */
export interface HostNet {
  systems: {
    bus: {
      events: HostSystemEvents['host/bus'];
      asks: {};
    };
    application: {
      events: ApplicationClientEvent;
      asks: ApplicationAsks;
    };
    packs: {
      events: never;
      asks: PacksAsks;
    };
    secrets: {
      events: never;
      asks: SecretsAsks;
    };
    settings: {
      events: never;
      asks: SettingsAsks;
    };
  };
  surfaces: {
    application: {
      events: HostSurfaceEvents['host/application'];
    };
    packs: {
      events: never;
    };
    settings: {
      events: HostSurfaceEvents['host/settings'];
    };
  };
  views: {
    application: {
      uses: { args: {}; result: Uses };
    };
    help: {
      catalog: { args: {}; result: HelpCatalog };
    };
    packs: {
      list: { args: {}; result: PackListView };
      catalog: { args: {}; result: DeclaredPacksView };
      dslDefinitions: { args: {}; result: DslDefinitions };
    };
    secrets: {
      stored: { args: {}; result: SecretsSnapshot };
    };
    settings: {
      snapshot: { args: {}; result: SettingsView };
    };
  };
  peers: {
    bus: {
      events: ReloadPackEvent | TeardownPackEvent | ActivatePackEvent | PackChangedEvent;
    };
    'role:brain': {
      events: { type: 'RESTART_BRAIN' };
    };
    'role:code': {
      events: { type: 'TEST_CLI_PROVIDER'; provider: string };
    };
    shellNotify: {
      events:
        | { type: 'ERROR'; title: string; detail?: string; warn?: readonly unknown[] }
        | { type: 'ERROR_PAGE'; title: string; detail: ShellFailure }
        | { type: 'WARN'; args: readonly unknown[] };
    };
    shellHost: {
      events: { type: 'ANNOUNCE_PACK_READY'; packId: string; registrationId: string } | { type: 'UNLOAD_PACK'; packId: string };
    };
    shellDeliver: {
      events: {
        type: 'DELIVER';
        ref: string;
        event: SurfaceEvent;
        asker?: _Asker;
        call?: Pick<Message, 'call' | 'answering'>;
      };
    };
    shellLifecycle: {
      events:
        | { type: 'STOP_FOR_RELOAD'; stopIds: string[]; packId: string; registrationId: string; surfaceIds: string[] | null }
        | { type: 'START_PACK_SURFACES'; surfaceIds: string[]; packId: string; registrationId: string; packSurfaceIds: string[] | null }
        | { type: 'UNLOAD_PACK_SURFACES'; surfaceIds: string[]; packId: string; activateId?: string };
    };
  };
}

export const hostState: ReturnType<typeof forNet<HostNet>> = /*#__PURE__*/ forNet<HostNet>((name) => resolveName(name, HOST_PACK_ID));
