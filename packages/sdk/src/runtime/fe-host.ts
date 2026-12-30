// The frontend's port: what the SDK's frontend code reaches in the renderer, bound once per window
import type { ArtifactDefinition } from '../artifacts/types.ts';
import type { BlockDefinition } from '../blocks/types.ts';
import type { FrontendBinding } from '../fe/pack-parts.ts';
import type { ReferenceTypeConfig, ReferenceBindings } from '../fe/reference-types.ts';
import type { PackCatalogView } from '../framework/pack-catalog.ts';
import type { ViewRequest, ViewUpdate } from '../framework/views.ts';
import type { FeClock } from '../fe/clock.ts';
import type { TerminalViewStream } from '../fe/terminal-views.ts';
import type { SettingsPort } from '../fe/settings.ts';
import type { ShellPrompts } from '../fe/prompts.ts';
import type { DraftStore } from '../fe/window-drafts.ts';
import type { Component } from 'vue';
import type { Port, System } from '@apackdev/state';
import type { Surface } from '../fe/surface.ts';
import type { TextEditorExtensionsBinding } from '../fe/text-editor-extensions.ts';
import type { PackExtensionsView } from './packs-view.ts';

/**
 * The window's way to the backend, as SDK code uses it: it tells a feature and asks it, as `@apackdev/state`'s `Port`
 * does, and follows its views. The host's shell extends it with what only the host reads, in `@apackdev/host/fe`.
 */
export interface FeClient extends Pick<Port, 'tell' | 'ask'> {
  /**
   * Subscribes this window to a view: `observer` hears its result, and each changed result after it, until the
   * returned function is called, after which it hears nothing. A dropped connection subscribes again once it is
   * back, so a subscription outlives a reconnect.
   */
  watchView(request: ViewRequest, observer: (update: ViewUpdate) => void): () => void;
}

/** The packs whose frontends the renderer registered, read-only: the code each has, by the names its manifest states */
export interface FePackRegistryView extends PackExtensionsView {
  /** Calls `listener` after each frontend that was registered, replaced or taken away */
  onChanged(listener: (packId: string) => void): () => void;
  /** Every registered surface, in registration order */
  surfaces(): Surface[];
  textEditor(): TextEditorExtensionsBinding[];
  /** The icon of a kind of step a pack adds to flows, by `<pack>/<name>` */
  stepIcon(type: string): Component | undefined;
  artifactBindings(): ReadonlyMap<string, FrontendBinding<ArtifactDefinition>>;
  blockBindings(): ReadonlyMap<string, FrontendBinding<BlockDefinition>>;
  referenceTypes(): ReadonlyMap<string, FrontendBinding<ReferenceTypeConfig>>;
  referenceCategories(): ReadonlyMap<string, FrontendBinding<ReferenceBindings['categories'][string]>>;
  /** The component a pack registered for an app extension slot */
  appExtension(slot: string): Component | undefined;
}

/** The running app, as the SDK reaches it in the renderer */
export interface FeHostRuntime {
  /** What every pack says of itself, whether or not its frontend is loaded */
  catalog: PackCatalogView;
  /** The per-window `@apackdev/state` system running `host/application` and every active surface. */
  stateSystem: System;
  /** The app's settings, as frontend code reads and changes them */
  settings: SettingsPort;
  /** What tells the person at this window something, and asks them */
  prompts: ShellPrompts;
  /** The window's client to the API */
  client: FeClient;
  /** The packs whose frontends the renderer registered */
  packs: FePackRegistryView;
  /** What was typed in this window and isn't saved. Without one it is gone with the window */
  drafts?: DraftStore;
  /**
   * Opens a connection to a terminal broker, to draw its sessions (`terminalViews`, `@apackdev/sdk/fe`). A
   * resource of the window, so the window binds it: the connection is the main process's, and it ends with
   * the page that asked for it. Absent where there is no broker to reach, which `terminalViews` answers as a
   * connection that is already over.
   */
  terminalViews?(target?: string): TerminalViewStream;
  /**
   * The window's shared clock (`hostClock`, `@apackdev/sdk/fe`). Absent in tests that bind no clock.
   */
  clock?: FeClock;
  /**
   * Registers a teardown callback that runs before the window closes its shared clock (`onHostDispose`,
   * `@apackdev/sdk/fe`). Returns an unregister function.
   */
  onDispose?(listener: () => void): () => void;
}

let bound: FeHostRuntime | undefined;

/** Binds the renderer's app; once per window, before any surface or pack frontend runs */
export function bindFeHost(runtime: FeHostRuntime): void {
  if (bound) throw new Error('A frontend host is already bound: bindFeHost runs once, at boot');
  bound = runtime;
}

/** @internal Tests only: forgets the bound frontend host */
export function unbindFeHost(): void {
  bound = undefined;
}

/** @internal Whether a frontend host is bound */
export function _isFeHostBound(): boolean {
  return bound !== undefined;
}

/** @internal The bound frontend host; throws, naming bindFeHost, when none is */
export function boundFeHost(): FeHostRuntime {
  if (!bound)
    throw new Error('No frontend host is bound: the renderer binds one at boot with bindFeHost(runtime) from @apackdev/sdk/runtime');
  return bound;
}
