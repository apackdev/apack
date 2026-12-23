import type { Clock, Defect } from '@apackdev/state';
import type { OpenEntity } from '@apackdev/sdk/events';
// The app shell's state, events and the I/O it's given. Its machine (machine.ts) reads the rest of the app only
// through these ports, so it runs the same in the renderer, over the API and the window, and in a pack's tests.
import type { AttentionItem } from '@apackdev/sdk/define';
import type { HotkeyEvent, SurfaceEvent, ShellPanelSizes, _HostBridge } from '@apackdev/sdk/fe';
import type { ViewUpdate } from '@apackdev/sdk/framework';
import type { HostSurfaceEvents, Message, _Asker } from '@apackdev/sdk/events';
import type { PackCommand } from '@apackdev/sdk/commands';
import type { ShellClient, ShellFailure } from '../../../fe/client.ts';
import type { ShellPackFrontends } from '../../../fe/pack-frontends.ts';
import type { ShellSurfaceCatalog } from '../../../fe/surface-selection.ts';
import type { FePackRegistry } from '../../../fe/pack-store.ts';
import type { WindowSettings } from '../../../fe/window-settings.ts';
import type { FeatureOffers } from '../../../packs/catalog-types.ts';
import type { Uses } from '../uses.ts';
import type { WindowAttention } from './attention.ts';
import type { WindowCommand } from './palette/commands.ts';
import type { PaletteChoice } from './palette/groups.ts';
import type { SearchSource } from './palette/search.ts';

/** Where the panel sizes the user sets are kept, so the next window opens with them */
export interface ShellStorage {
  loadPanelSizes(): Partial<ShellPanelSizes> | undefined;
  savePanelSizes(sizes: ShellPanelSizes): void;
}

/** How the shell tells the user something went wrong */
export interface ShellNotify {
  /** A toast */
  error(title: string, detail?: string): void;
  /** Replaces the window with the error page */
  errorPage(title: string, detail: ShellFailure): void;
  /** Takes the error page down and shows the window again, if the page shown is the one `title` put up */
  clearErrorPage(title: string): void;
}

/** The packs as the shell reads them: the surfaces to show, and what their features offer the window */
export interface ShellCatalog extends ShellSurfaceCatalog {
  offers(): readonly FeatureOffers[];
}

/** The I/O the shell is given */
export interface ShellOptions {
  /** This window's registered pack frontends: the surfaces the shell starts with, and what a new person is welcomed with */
  packs: Pick<FePackRegistry, 'getRegisteredSurfaces' | 'surfaceBindings' | 'designation' | 'getAppExtension'>;
  catalog: ShellCatalog;
  client: ShellClient;
  settings: Pick<WindowSettings, 'port' | 'onFeatureChanged'>;
  packFrontends: ShellPackFrontends;
  storage: ShellStorage;
  notify: ShellNotify;
  /** Where the key and mouse listeners attach (the window); with none, none attach */
  target?: EventTarget;
  /** What is pressed over a page of the in-app browser; left out where there is none */
  pageKeys?: _HostBridge['pageKeys'];
  /** What the system tells of what needs the person; left out where there is no system to tell it */
  attention?: _HostBridge['attention'];
  /** Optional clock override for the frontend `@apackdev/state` system; defaults to `boundFeHost().clock` or wall clock. */
  clock?: Clock;
  /** Optional hook called when the frontend `@apackdev/state` system reports a defect. */
  onDefect?: (defect: Defect) => void;
}

/** What a window's shell starts with */
export interface ShellParams {
  /** The surface a popout opens on; opened once its pack's frontend has added it */
  initialSurfaceId?: string;
  /** Whether this is a main window, which opens on the surface last open and records the one it opens; a popout does neither */
  ownsLastActiveSurface?: boolean;
}

/** Who a message says made it */
export type MessageSender = Pick<Message, 'from' | 'via'>;

/**
 * Who made a request, in the two forms the shell needs — **one declaration rather than one per hop.** Both come
 * off the same `Message`, so they travel together and each survives however long the request waited for its
 * pack's frontend.
 *
 * The two are not the same fact and must not be collapsed into one field: `from` is a pack and `via` is what in
 * it, which is what a refusal can name usefully and what nothing can answer; `asker` is a participant, which is
 * the only thing that can be.
 */
export interface RequestSender extends MessageSender {
  /**
   * Where an answer goes, so the receiving surface's handler is handed a `reply` that reaches whoever asked.
   * Absent for the shell's own sends — a lifecycle event, a hotkey, a navigation — and for an `OPEN_SURFACE`,
   * which is a navigation command rather than a question.
   *
   * The address whole, not a ref: it is built at the door it arrived through (`deliverInWindow` in the SDK, as
   * `askerOf` does on the bus) and carried untouched from there to the delivery. It was a ref through four
   * hops with the channel rebuilt at the end, which read as a fact about this queue and was a guess — right
   * only while every request in it came from a window, and silently wrong for the first that did not.
   */
  asker?: _Asker;
}

/** Asking for a surface: which one, whether to open it or only hand it its events, and who asked */
export interface SurfaceRequest {
  entityToken?: string;
  surface: string;
  select: boolean;
  sender: RequestSender;
  /**
   * Whether this send is an answer to a question rather than something a person asked for. It travels with the
   * request because the wait is what makes it matter: a reply to a surface whose pack is still loading sits in
   * the queue, and what tells the user about it when loading settles would be a toast nobody could act on.
   *
   * Set only by `reply` (`deliverInWindow`, `@apackdev/sdk/events`). Not a property of the asker: a send *to* an
   * asker is an answer, a send *from* one is not, and both carry the same `sender`.
   */
  answering?: string;
  /**
   * The call the send itself is, so the surface's own guards can read `callOf(event)` for a request as well as
   * for an answer. Forwarded from the envelope by `deliverInWindow`.
   */
  call?: string;
}

/** A request with the events the surface is to be handed, as it waits for the surface's pack to load */
export type WaitingRequest = SurfaceRequest & { events: SurfaceEvent[] };

/** The palette, and what becomes of what a person chose in it */
export interface PaletteState {
  isOpen: boolean;
  /** The commands it lists: those that applied when it opened, but for the one that opens it */
  commands: readonly WindowCommand[];
  /** What it opened narrowed to */
  within?: SearchSource;
  /** It opened over a page of the in-app browser, which has the keyboard again after it */
  inPage?: boolean;
  /** What was chosen in it. It is done once the palette is gone from the screen, and has given the focus back */
  chosen?: ChosenAction;
}

/** What a choice comes to */
export type ChosenAction = Extract<ShellEvent, { type: 'RUN_COMMAND' | 'OPEN_SURFACE' | 'OPEN_ATTENTION' }>;

/** What a feature lists now as needing the person, or why it can't */
export interface AttentionListed {
  type: 'ATTENTION_LISTED';
  /** Its ref */
  from: string;
  label: string;
  update: ViewUpdate<readonly AttentionItem[]>;
}

export interface ShellContext {
  /** What can be done by name in this window: what the window does itself, then what its surfaces do */
  windowCommands: readonly WindowCommand[];
  /** The features that can be searched */
  searchSources: readonly SearchSource[];
  palette: PaletteState;
  /** What the person chose in the palette so far, the host's (AppState) */
  uses: Uses;
  /** What needs the person, in the order they go through it */
  attention: readonly WindowAttention[];
  /** Why a feature can't say what needs the person, by its ref and as it is shown. What it said last is still listed */
  attentionProblems: Readonly<Record<string, string>>;
  /** Where the person went last, by its key: the next one is counted from it */
  lastAttention: string | null;
  /** Where they go once its feature has listed it: a notification that was clicked can have opened the window */
  wantedAttention: string | null;
  defaultToggles: {
    canvas: boolean;
  };
  activeSurfaceId: string;
  /**
   * The surface ref a pack claims as the app's default, or `null` until one has. Every pack's frontend loads
   * after this window is up, so `null` is the state the app starts in rather than a failure.
   */
  defaultSurfaceId: string | null;
  /**
   * Whether to open the default surface as soon as a pack claims one. True for a window that started with no
   * default and nothing specific to show; cleared the moment anything else decides what is open — the user
   * selecting a tab, the host naming the surface last open, or a request for a particular surface.
   */
  wantsDefaultSurface: boolean;
  surfaceIds: string[];
  /** Which tabs show, the host's (AppState) */
  surfaceVisibility: Record<string, boolean>;
  /** The chat's slash commands, the app's: whichever feature plays the `commands` designation serves them */
  commands: PackCommand[];
  /** The surfaces opened, for back and forward */
  surfaceHistory: string[];
  historyIndex: number;
  /** Monotonic per-surface generation bumped on each start/reload so Vue panes remount cleanly. */
  surfaceGenerations: Record<string, number>;
  panelSizes: ShellPanelSizes;
  hotkeysDisabled: boolean;
  /** A main window's: it opens on the surface last open and records the one it opens. A popout's surface isn't the app's */
  ownsLastActiveSurface: boolean;
  /**
   * A surface to open that isn't registered yet: the one a popout opens on, or the one last open, when an external
   * pack's frontend adds it after this window starts. Opened when its pack's surfaces arrive, unless the user has
   * opened another surface by then.
   */
  pendingSurfaceId: string | null;
  /**
   * Work waiting on a surface that isn't registered while pack frontends are still loading: an `OPEN_SURFACE`
   * (`select: true`) or a `SEND_TO_SURFACE`. One queue, because the wait is the same question — has that pack's
   * frontend arrived — and `select` is the only thing that differs once it has.
   */
  awaitingSurface: WaitingRequest[];
  /** Whether this window's bus subscription is established; it reconnects after the connection drops */
  busSubscribed: boolean;
  /** Whether the pack frontend loader is running: one run at a time, so a pack is never loaded twice */
  packLoadRunning: boolean;
  /** The packs changed while the loader was running, over what ran when it started, so it runs again */
  packLoadQueued: boolean;
  /** The connection was lost: every frontend is loaded again, since its surfaces missed what was sent meanwhile */
  packFrontendsNeedRefresh: boolean;
  /** Accepted frontend resources by backend lifetime; failed candidates retain the prior revision. */
  acceptedPackRuntimes: Record<string, string>;
  /**
   * Of those, the packs whose frontend entry loaded — so their systems are waiting for the startup data this
   * window's CLIENT_CONNECTED held back. A pack with no frontend code isn't one: the bus sent its systems that
   * already. Which surfaces each contributed isn't kept: a surface's id names its pack.
   */
  packsWithFrontend: string[];
  /** Whether the loader has finished once: until it has, a surface that isn't here may be one it brings */
  packFrontendsLoaded: boolean;
}

export type ShellEvent =
  | OpenEntity
  | { type: 'ENTITY_OPEN_FINISHED'; token: string }
  /**
   * A selection the shell makes itself: an open whose surface is here, the default surface, the last-active surface
   * restored. Unlike `SELECT_SURFACE`, a person's choice, it cancels no entity open and supersedes no waiting open.
   */
  | { type: 'SELECT_SURFACE_BY_SHELL'; surface: string }
  | { type: 'SURFACE_DECLARATIONS_CHANGED' }
  | { type: 'SELECT_SURFACE'; surface: string; historyIndex?: number }
  | { type: 'OPEN_SURFACE'; surface: string; events: SurfaceEvent[]; entityToken?: string }
  | ({ type: 'SEND_TO_SURFACE'; surface: string; events: SurfaceEvent[]; answering?: string; call?: string } & RequestSender)
  /** Hands an opened surface its events, once the shell has selected it */
  | {
      type: 'DELIVER_SURFACE_EVENTS';
      surface: string;
      events: SurfaceEvent[];
      asker?: RequestSender['asker'];
      answering?: string;
      call?: string;
      entityToken?: string;
    }
  | { type: 'OPEN_PALETTE'; within?: SearchSource; inPage?: boolean }
  | { type: 'CLOSE_PALETTE' }
  | { type: 'CHOOSE'; choice: PaletteChoice }
  /** The palette is gone from the screen */
  | { type: 'PALETTE_CLOSED' }
  /**
   * Does what one of `windowCommands` says, by its key. `isChosen` is from the palette, by which its surface is opened;
   * its shortcut finds the person in it. `inPage`: pressed over a page of the in-app browser
   */
  | { type: 'RUN_COMMAND'; command: string; isChosen?: boolean; inPage?: boolean }
  /** Its keys were let go of */
  | { type: 'RELEASE_COMMAND'; command: string }
  /** The person gave commands other keys, or took them back */
  | { type: 'SHORTCUTS_CHANGED' }
  | AttentionListed
  /** Goes to something that needs the person, by its key */
  | { type: 'OPEN_ATTENTION'; key: string }
  | { type: 'OPEN_NEXT_ATTENTION' }
  | { type: 'DEFAULT_TOGGLE'; area: 'canvas' }
  | { type: 'TRAIL_CLICK'; target: string; info?: unknown }
  | { type: 'DELIVER_ENTITY'; surface: string; event: OpenEntity }
  | { type: 'NOTIFY_ERROR'; title: string; detail: string }
  | { type: '_START_PACK_SURFACES'; packId: string; registrationId: string; surfaceIds: string[] | null }
  | { type: '_COMMIT_PACK_FRONTEND'; packId: string; registrationId: string; surfaceIds: string[] | null }
  | { type: '_FINISH_PACK_UNLOAD'; packId: string; activateId?: string }
  | { type: 'RESIZE_PANEL'; panel: 'canvas' | 'inspection'; size: number }
  | { type: 'TOGGLE_INSPECTION_PANEL' }
  | { type: 'MAXIMIZE_CHAT' }
  | { type: 'RESTORE_CHAT' }
  | { type: 'SWITCH_SURFACE_UP' }
  | { type: 'SWITCH_SURFACE_DOWN' }
  | { type: 'NAVIGATE_BACK' }
  | { type: 'NAVIGATE_FORWARD' }
  /** Keys that no command took, for the hotkeys that features keep among their settings */
  | { type: 'FORWARD_HOTKEY'; event: HotkeyEvent }
  | { type: 'HOTKEYS_RECORDING_START' }
  | { type: 'HOTKEYS_RECORDING_END' }
  // What the host's application system and pack systems send this surface; their OPEN_SURFACE arrives as
  // OPEN_SURFACE_FROM_APP, which only a main window acts on
  | Exclude<HostSurfaceEvents['host/application'], { type: 'OPEN_SURFACE' }>
  | { type: 'OPEN_SURFACE_FROM_APP'; surface: string; events?: SurfaceEvent[] }
  | { type: 'SET_SURFACE_VISIBILITY'; surface: string; visible: boolean }
  | { type: 'CLOSE_DEV_LETTER' }
  | {
      type: 'SYSTEM_ERROR';
      errorId?: string;
      title?: string;
      message: string;
      source?: string;
      operation?: string;
      entityId?: string;
      severity?: 'diagnostic' | 'error' | 'fatal';
      stack?: string;
      timestamp?: number;
    }
  | { type: 'BACKEND_ERROR'; error: ShellFailure }
  | { type: 'BUS_SUBSCRIBED' }
  | { type: 'BUS_CONNECTION_LOST' }
  /** Bring this window's frontends in line with the packs the backend runs */
  | { type: 'LOAD_PACK_FRONTENDS' }
  /** The loader finished; `failedPacks` threw while loading */
  | { type: 'PACK_FRONTENDS_SETTLED'; failedPacks: { packId: string; error: string }[] }
  /**
   * A pack's frontend was accepted, with its surface refs, or null for a pack without frontend code.
   * Refused candidates do not emit this event.
   */
  | { type: 'PACK_FRONTEND_LOADED'; packId: string; registrationId: string; surfaceIds: string[] | null }
  /** A pack's frontend is to go from this window: the backend no longer runs the pack, or refused what replaced it */
  | { type: 'PACK_SURFACES_UNLOADED'; packId: string };
