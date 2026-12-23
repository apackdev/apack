// The events the app itself sends every feature, and those its own features take: in types, and as values that a send is
// checked against while the app runs.
import type { EARS } from '@elmdb/ears';
import type { PackCommand } from '../commands/index.ts';
import type { HelpTarget } from '../framework/pack-help.ts';
import type { NormalizeAsks } from './ask.ts';
import { eventTypes } from './event-types.ts';

/** A surface's feature had its settings changed: as they now apply. Its system hears it too, with what changed */
export type FeatureSettingsUpdated = { type: 'FEATURE_SETTINGS_UPDATED'; settings: unknown };

/** An entity to show, for a surface that declares it opens those (`opens`) */
export type OpenEntity = { type: 'OPEN_ENTITY'; id: EARS.EntityId };

/** What every surface takes from the app, so no pack declares it */
export const SURFACE_EVENT_TYPES = eventTypes<FeatureSettingsUpdated | OpenEntity>()('FEATURE_SETTINGS_UPDATED', 'OPEN_ENTITY');

/** What the host's surfaces take, by ref. Any pack may send them */
export type HostSurfaceEvents = {
  'host/application':
    // The app's own send after each client connection (`ApplicationConnectedEvent`, @apackdev/host/bus): whether
    // the user onboarded, which surfaces' tabs show, and the surface the user last had open
    | { type: 'CLIENT_CONNECTED'; hasOnboarded: boolean; surfaceVisibility: Record<string, boolean>; lastActiveSurface?: string }
    // The app's own send when a surface's tab is shown or hidden, or a pack's defaults change
    | { type: 'SURFACE_VISIBILITY_UPDATED'; surfaceVisibility: Record<string, boolean> }
    // The app's own send when the chat's slash commands change: the feature playing the `commands` designation came,
    // went or wrote, so the shell holds the list every editor in this window reads
    | { type: 'COMMANDS_UPDATED'; commands: PackCommand[] }
    // The user finished onboarding: the shell leaves its onboarding layout
    | { type: 'ONBOARDING_COMPLETE' }
    // Opens a surface, by its ref, in the app's main windows (a popout keeps the surface it shows) and hands its actor
    // `events`; the shell waits for a surface whose pack's frontend is still loading
    | { type: 'OPEN_SURFACE'; surface: string; events?: Array<{ type: string; [key: string]: unknown }> }
    // From a surface that is to show something in its side panel, which the user may have hidden
    | { type: 'SHOW_SIDE_PANEL' };
  /** The app's Settings view, which shows the packs' help as well */
  'host/settings':
    // What `openSettings` sends: a page by its name, or by the path of whose settings it shows
    { type: 'PAGE.OPEN'; page: string } | { type: 'HELP.OPEN'; target: HelpTarget };
};

/** What the host's systems are asked by pack code, by ref: nothing yet */
export type HostSystemAsks = {};

/** Normalized asks for a host system ref, `{}` when that host system declares none. */
export type HostSystemAsksOf<K extends string> = K extends keyof HostSystemAsks ? NormalizeAsks<HostSystemAsks[K]> : {};

/** What the host's systems are told by pack code, by ref */
export type HostSystemEvents = {
  // A pack whose data changed outside a pack change (its content imported) has the running systems read it again
  'host/bus': { type: 'PACK_CHANGED'; packId: string };
  // The feature playing the `commands` designation wrote: it says so rather than sending the list, since the app
  // reads the list from the designation and every window needs it, not whoever happened to be told
  'host/application': { type: 'COMMANDS_CHANGED' };
};

export const HOST_SYSTEM_EVENT_TYPES = {
  'host/bus': eventTypes<HostSystemEvents['host/bus']>()('PACK_CHANGED'),
  'host/application': eventTypes<HostSystemEvents['host/application']>()('COMMANDS_CHANGED'),
} satisfies Record<keyof HostSystemEvents, readonly string[]>;

export const HOST_SURFACE_EVENT_TYPES = {
  'host/application': eventTypes<HostSurfaceEvents['host/application']>()(
    'CLIENT_CONNECTED',
    'SURFACE_VISIBILITY_UPDATED',
    'COMMANDS_UPDATED',
    'ONBOARDING_COMPLETE',
    'OPEN_SURFACE',
    'SHOW_SIDE_PANEL',
  ),
  'host/settings': eventTypes<HostSurfaceEvents['host/settings']>()('HELP.OPEN', 'PAGE.OPEN'),
} satisfies Record<keyof HostSurfaceEvents, readonly string[]>;
