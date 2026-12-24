// The app shell as frontend code reaches it: what it may read and what it may ask. The shell is the host
// `application` feature's surface, running on the window's `@apackdev/state` `System` under `host/application`.
import { getCurrentScope, onScopeDispose, shallowReadonly, shallowRef, type Ref } from 'vue';
import type { Surface } from './surface.ts';
import { boundFeHost } from '../runtime/fe-host.ts';
import type { Shortcut } from '../utils/shortcut.ts';
import { HOST_APPLICATION_REF } from './navigation.ts';
import { ask, confirm, notify, type ShellPrompts } from './prompts.ts';

/** An event for a surface's actor */
export type SurfaceEvent = { type: string; [key: string]: unknown };

/** How the window's panels are laid out */
export interface ShellPanelSizes {
  /** The canvas's share of the main area's height, in percent */
  canvasHeight: number;
  /** The inspection panel's width in pixels; 0 while it's collapsed */
  inspectionWidth: number;
  /** The width to restore the inspection panel to after it was collapsed */
  previousInspectionWidth?: number;
  /** Whether the chat fills the main area, the canvas hidden */
  chatMaximized?: boolean;
}

/** Whether the chat is shut: from this share of the main area on, the canvas leaves it nothing but its own bar */
export const isChatShut = ({ canvasHeight, chatMaximized }: ShellPanelSizes): boolean => !chatMaximized && canvasHeight >= 93;

/** The shell's state frontend code may read */
export interface HostShellState {
  /** Every registered surface ref, in the order the tabs show them */
  surfaceIds: readonly string[];
  /** The ref of the surface open in this window */
  activeSurfaceId: string;
  /** Which surfaces' tabs show, by ref; a surface absent from it shows */
  surfaceVisibility: Readonly<Record<string, boolean>>;
  /** What the palette lists of every surface, each by its feature's ref and its own `id`, with the keys it has now */
  windowCommands: readonly { readonly key: string; readonly shortcut?: Shortcut }[];
  panelSizes: ShellPanelSizes;
}

/** The events frontend code may send the shell */
export type HostShellEvent =
  | import('../events/index.ts').OpenEntity
  /**
   * Opens the surface at a ref and hands its actor `events`. The shell waits for a surface whose pack's frontend is
   * still loading, and reports a ref no pack provides once loading has settled.
   */
  | { type: 'OPEN_SURFACE'; surface: string; events: SurfaceEvent[] }
  /**
   * Hands a surface's actor `events` without opening it. The same wait as `OPEN_SURFACE` — a surface whose pack's
   * frontend is still loading is waited for, and one no pack provides is reported once loading settles — but the
   * surface the user has open doesn't change: a send is not a navigation. `by` is who sent it, as in a `Message`.
   */
  | { type: 'SEND_TO_SURFACE'; surface: string; events: SurfaceEvent[]; by?: string }
  | { type: 'RESTORE_CHAT' }
  | { type: 'SHOW_CHAT' }
  | { type: 'SET_SURFACE_VISIBILITY'; surface: string; visible: boolean }
  | { type: 'CLOSE_DEV_LETTER' }
  | { type: 'PAUSE_SHORTCUTS' }
  | { type: 'RESUME_SHORTCUTS' };

/**
 * The shell, for a component or composable: its state as read-only refs, kept current, and what it may ask of it. What it says
 * to a person and asks them is there without a scope too: `notify`, `confirm` and `ask` of this package
 */
export interface Shell extends ShellPrompts {
  surfaces: Readonly<Ref<readonly Surface[]>>;
  activeSurface: Readonly<Ref<Surface>>;
  surfaceVisibility: Readonly<Ref<Readonly<Record<string, boolean>>>>;
  panelSizes: Readonly<Ref<ShellPanelSizes>>;
  isOnboarding: Readonly<Ref<boolean>>;
  /** Shows the canvas again when the chat is maximized */
  restoreChat(): void;
  /** Gives the chat its room again when it is shut */
  showChat(): void;
  /** Shows or hides the tab of the surface at `ref`, in every window */
  setSurfaceVisible(ref: string, visible: boolean): void;
  /** Has the window's shortcuts do nothing while one is being recorded, and work again after */
  pauseShortcuts(): void;
  resumeShortcuts(): void;
  /** Closes the welcome letter and goes on with onboarding */
  closeDevLetter(): void;
}

interface ShellSystemValue {
  readonly at: string;
  readonly data: HostShellState;
}

function readShellValue(sys: { read(of: { ref: string }): unknown }): ShellSystemValue | undefined {
  return sys.read({ ref: HOST_APPLICATION_REF }) as ShellSystemValue | undefined;
}

function sameSurfaces(a: readonly Surface[], b: readonly Surface[]): boolean {
  return a.length === b.length && a.every((surface, index) => surface === b[index]);
}

/**
 * The app shell. Its refs follow `host/application` on the window's `@apackdev/state` system for as long as the
 * calling scope lives (a component's setup, or an effect scope), and stop following it when that scope is disposed.
 * Outside a scope it throws: nothing would ever stop the refs following the shell.
 */
export function useShell(): Shell {
  if (!getCurrentScope()) {
    throw new Error(
      "useShell() runs in a component's setup or an effect scope (effectScope().run(() => useShell())): its refs follow the shell until that scope is disposed",
    );
  }
  const host = boundFeHost();
  const sys = host.stateSystem;
  const resolveSurfaces = (ids: readonly string[]): readonly Surface[] => {
    const registered = host.packs?.surfaces?.() ?? [];
    const byId = new Map<string, Surface>(registered.map((surface) => [surface.id, surface]));
    return ids.flatMap((id) => {
      const surface = byId.get(id);
      return surface ? [surface] : [];
    });
  };
  const extract = (snap: ShellSystemValue) => {
    const surfaces = resolveSurfaces(snap.data.surfaceIds);
    const activeSurface =
      surfaces.find((surface) => surface.id === snap.data.activeSurfaceId)
      ?? host.packs?.surfaces?.().find((surface) => surface.id === snap.data.activeSurfaceId);
    return {
      surfaces,
      activeSurface: activeSurface as Surface,
      surfaceVisibility: snap.data.surfaceVisibility,
      panelSizes: snap.data.panelSizes,
      isOnboarding: snap.at === 'onboarding' || snap.at.startsWith('onboarding.'),
    };
  };
  const initialSnap = readShellValue(sys);
  if (!initialSnap) {
    throw new Error('The app shell has not been started yet: host/application is not running in stateSystem');
  }
  const initial = extract(initialSnap);
  const refs = {
    surfaces: shallowRef(initial.surfaces),
    activeSurface: shallowRef(initial.activeSurface),
    surfaceVisibility: shallowRef(initial.surfaceVisibility),
    panelSizes: shallowRef(initial.panelSizes),
    isOnboarding: shallowRef(initial.isOnboarding),
  };
  const stop = sys.subscribe((changed) => {
    if (!changed.includes(HOST_APPLICATION_REF)) return;
    const snap = readShellValue(sys);
    if (!snap) return;
    const next = extract(snap);
    // A ref changes only when its value does, so a component reading one field isn't re-rendered for another
    if (!sameSurfaces(refs.surfaces.value, next.surfaces)) refs.surfaces.value = next.surfaces;
    if (refs.activeSurface.value !== next.activeSurface) refs.activeSurface.value = next.activeSurface;
    if (refs.surfaceVisibility.value !== next.surfaceVisibility) refs.surfaceVisibility.value = next.surfaceVisibility;
    if (refs.panelSizes.value !== next.panelSizes) refs.panelSizes.value = next.panelSizes;
    if (refs.isOnboarding.value !== next.isOnboarding) refs.isOnboarding.value = next.isOnboarding;
  });
  onScopeDispose(stop);

  const send = (event: HostShellEvent) => sys.send({ ref: HOST_APPLICATION_REF }, event);

  return {
    surfaces: shallowReadonly(refs.surfaces),
    activeSurface: shallowReadonly(refs.activeSurface),
    surfaceVisibility: shallowReadonly(refs.surfaceVisibility),
    panelSizes: shallowReadonly(refs.panelSizes),
    isOnboarding: shallowReadonly(refs.isOnboarding),
    restoreChat: () => send({ type: 'RESTORE_CHAT' }),
    showChat: () => send({ type: 'SHOW_CHAT' }),
    setSurfaceVisible: (ref, visible) => send({ type: 'SET_SURFACE_VISIBILITY', surface: ref, visible }),
    pauseShortcuts: () => send({ type: 'PAUSE_SHORTCUTS' }),
    resumeShortcuts: () => send({ type: 'RESUME_SHORTCUTS' }),
    closeDevLetter: () => send({ type: 'CLOSE_DEV_LETTER' }),
    notify,
    confirm,
    ask,
  };
}
