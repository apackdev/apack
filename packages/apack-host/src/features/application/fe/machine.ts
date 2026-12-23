// The app shell: the host `application` feature's frontend state, running on one per-window `@apackdev/state` `System`
// alongside every host and pack surface (`shell.ts`). This is where it is — connecting, connected, onboarding, failed —
// and what a connection brings; what it does with each event is a module per concern, over one `ShellScope`.
import { given } from '@apackdev/state';
import type { HostShellEvent, HostShellState } from '@apackdev/sdk/fe';
import { hostState } from '../../../state.ts';
import { attentionHandlers, followAttention } from './attention.ts';
import { createEntityOpeningState } from './entity-opening.ts';
import { errorHandlers } from './errors.ts';
import { hotkeyHandlers } from './hotkeys.ts';
import { listenHotkeys, listenMouse } from './input.ts';
import { listenKeys, listenPageKeys } from './keys.ts';
import { chatRestored } from './layout.ts';
import { navigationHandlers } from './navigation.ts';
import { createPackFrontendLoaderState } from './pack-frontends.ts';
import { packSurfaceHandlers } from './pack-surfaces.ts';
import { CLOSED, openPalette, paletteHandlers } from './palette/handlers.ts';
import { panelHandlers, saved } from './panels.ts';
import { createShellScope, type ShellHandlerScope, type ShellRuntimeBridge, type ShellScope, type ShellShape } from './shell-scope.ts';
import { surfaceRequestHandlers } from './surface-requests.ts';
import type { ShellContext, ShellEvent, ShellOptions } from './types.ts';

/** The title of the page that says the backend has not answered, which is the page a connection takes down */
const UNREACHABLE = 'Unable to connect';

/**
 * Compiles only while the shell accepts every event the SDK's `HostShellEvent` lets frontend code send, and holds
 * the state `HostShellState` lets frontend code read: a change to either side fails the typecheck here, not a pack
 * at runtime.
 */
function satisfiesHostShell<_Contract extends [true, true]>(): void {}
satisfiesHostShell<[[HostShellEvent] extends [ShellEvent] ? true : false, ShellContext extends HostShellState ? true : false]>();

type Connected = Extract<ShellEvent, { type: 'CLIENT_CONNECTED' }>;

/** What the host's `application` system sends on a connection, taken in: the tabs' visibility, and the surface last open */
function applicationState(
  { surfaceVisibility, lastActiveSurface }: Connected,
  { data, raise }: Pick<ShellHandlerScope, 'data' | 'raise'>,
): Partial<ShellContext> {
  const patch: Partial<ShellContext> = { surfaceVisibility };
  if (!data.ownsLastActiveSurface || !lastActiveSurface) return patch;
  patch.wantsDefaultSurface = false;
  if (lastActiveSurface === data.activeSurfaceId) return patch;
  if (data.surfaceIds.includes(lastActiveSurface)) raise({ type: 'SELECT_SURFACE_BY_SHELL', surface: lastActiveSurface });
  else patch.pendingSurfaceId = lastActiveSurface;
  return patch;
}

/** The first connection, however long it took: into onboarding for someone who hasn't been through it, else the app */
const onFirstConnection =
  ({ mayWelcome }: ShellScope) =>
  (event: Connected, scope: Pick<ShellHandlerScope, 'data' | 'raise'>) => {
    const applied = applicationState(event, scope);
    if (event.hasOnboarded !== false || !mayWelcome(scope.data)) return { at: 'running.connected' as const, data: applied };
    // Maximized for the moment, so not saved
    return { at: 'onboarding.letter' as const, data: { ...applied, panelSizes: { ...scope.data.panelSizes, chatMaximized: true } } };
  };

/**
 * The host `application` frontend `@apackdev/state` definition.
 * Exported directly so `apack-state-graph` can analyze the shell state graph and `HostSurfaces` can type it.
 */
export function createShellState(options: ShellOptions, runtime: ShellRuntimeBridge) {
  const { packs, catalog, packFrontends, client, storage, notify, target, pageKeys } = options;
  const scope = createShellScope(options, runtime);

  return hostState<ShellShape, ShellEvent>()({
    initial: 'running',
    data: {
      surfaceIds: given,
      surfaceVisibility: {},
      commands: [],
      windowCommands: given,
      searchSources: given,
      palette: CLOSED,
      uses: {},
      attention: [],
      attentionProblems: {},
      lastAttention: null,
      wantedAttention: null,
      activeSurfaceId: given,
      defaultSurfaceId: given,
      wantsDefaultSurface: given,
      surfaceHistory: given,
      historyIndex: 0,
      surfaceGenerations: given,
      defaultToggles: { canvas: false },
      panelSizes: given,
      hotkeysDisabled: false,
      ownsLastActiveSurface: given,
      pendingSurfaceId: given,
      awaitingSurface: [],
      busSubscribed: false,
      packLoadRunning: false,
      packLoadQueued: false,
      packFrontendsNeedRefresh: false,
      acceptedPackRuntimes: {},
      packsWithFrontend: [],
      packFrontendsLoaded: false,
    },
    starts: () => ({
      entityOpening: createEntityOpeningState(scope.entityOpening),
      packLoader: createPackFrontendLoaderState(catalog, packFrontends),
    }),
    follows: (follow) => ({
      uses: follow('application', 'uses', {
        updated: (update) => {
          if (update.ok) return { data: { uses: update.value } };
        },
      }),
    }),
    // One that isn't counted is only listed later the next time
    calls: ({ many }) => ({ countUse: many('application', 'countUse', { done: () => {} }) }),
    setup: ({ raise }) => {
      const raiseAndFlush = (event: ShellEvent) => {
        raise(event);
        runtime.afterExternalStep();
      };
      const stopCatalog = catalog.subscribe(() => raiseAndFlush({ type: 'SURFACE_DECLARATIONS_CHANGED' }));
      const keys = { data: runtime.data, surfaceData: runtime.surfaceData, send: raiseAndFlush };
      const stopKeys = listenKeys(target, keys);
      const stopPageKeys = listenPageKeys(pageKeys, keys);
      const stopHotkeys = listenHotkeys(target, raiseAndFlush);
      const stopMouse = listenMouse(target, raiseAndFlush);
      return () => {
        stopMouse();
        stopHotkeys();
        stopPageKeys();
        stopKeys();
        stopCatalog();
      };
    },
    states: {
      onboarding: {
        initial: 'letter',
        on: {
          ONBOARDING_COMPLETE: (_event, { data }) => ({
            at: 'running.connected',
            data: { panelSizes: saved(storage, chatRestored(data.panelSizes)) },
          }),
        },
        states: {
          letter: {
            on: {
              CLOSE_DEV_LETTER: (_event, { raise }) => {
                const threads = packs.designation('threads');
                if (threads) raise({ type: 'SELECT_SURFACE', surface: threads });
                return { at: 'onboarding.wizard' };
              },
            },
          },
          wizard: {},
        },
      },
      running: {
        initial: 'connecting',
        states: {
          connecting: {
            // Half a minute without a connection is when the user is told, and never when the shell stops waiting
            // for one: a clock says how long it has been, and cannot say that the backend will not answer.
            run: async ({ sleep }) => {
              await sleep(30_000);
              return { at: 'running.unreachable' };
            },
            failed: () => {},
            on: { CLIENT_CONNECTED: onFirstConnection(scope) },
          },
          // Still waiting, with the user told. A connection that arrives now takes the page down and carries on:
          // a backend slow to start on a busy machine, or on a first boot, is not one that failed.
          unreachable: {
            run: async ({ outside, onExit }) => {
              onExit(() => notify.clearErrorPage(UNREACHABLE));
              const details = await outside(() => client.describeConnection());
              notify.errorPage(UNREACHABLE, details);
            },
            failed: () => {},
            on: { CLIENT_CONNECTED: onFirstConnection(scope) },
          },
          connected: {
            // Only here, since nothing is to need someone who is still being shown around
            setup: ({ raise }) =>
              followAttention(options, (listed) => {
                raise(listed);
                runtime.afterExternalStep();
              }),
            on: {
              // The backend reconnected (after a crash and restart, say)
              CLIENT_CONNECTED: (event, scope) => ({ at: 'running.connected', data: applicationState(event, scope) }),
              OPEN_PALETTE: openPalette(scope),
            },
          },
        },
      },
      // The backend failed for good and said so: nothing but a reload brings the window back from here
      error: {},
    },
    on: {
      ...surfaceRequestHandlers(scope),
      ...packSurfaceHandlers(scope),
      ...navigationHandlers(scope),
      ...hotkeyHandlers(scope),
      ...paletteHandlers(scope),
      ...attentionHandlers,
      ...panelHandlers(scope),
      ...errorHandlers,
      COMMANDS_UPDATED: (event) => ({ data: { commands: event.commands } }),
      NOOP: () => {},
    },
  });
}

export type ShellState = ReturnType<typeof createShellState>;
