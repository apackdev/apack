// What the shell's handlers share: the state's shape, the frontends and declarations they look surfaces up in, and how a
// request for a surface that isn't here is refused. Each concern's handlers are a module of their own beside this one,
// written over a `ShellScope`; `machine.ts` puts them together.
import type { Def, EventScope, Read } from '@apackdev/state';
import type { Surface } from '@apackdev/sdk/fe';
import { senderSuffix } from '@apackdev/sdk/events';
import { getEligibleSurface, selectDefaultSurfaceDeclaration, selectSurfaceDeclaration } from '../../../fe/surface-selection.ts';
import type { HostNet } from '../../../state.ts';
import type { ApplicationAsks } from '../asks.ts';
import { NOT_CONNECTED, type EntityOpeningOptions, type EntityOpeningState } from './entity-opening.ts';
import type { PackFrontendLoaderState } from './pack-frontends.ts';
import type { SurfaceData } from './palette/commands.ts';
import type { ShellContext, ShellEvent, ShellOptions, SurfaceRequest } from './types.ts';

export type ShellShape = {
  data: ShellContext;
  starts: {
    entityOpening: EntityOpeningState;
    packLoader: PackFrontendLoaderState;
  };
  calls: {
    countUse: { readonly many: ApplicationAsks['countUse']['args'] };
  };
  states: {
    onboarding: {
      states: {
        letter: {};
        wizard: {};
      };
    };
    running: {
      states: {
        connecting: {};
        unreachable: {};
        connected: {};
      };
    };
    error: {};
  };
};

/** The shell's handlers by event, as `machine.ts` declares them: a concern's module `satisfies` a part of it */
export type ShellHandlers = NonNullable<Def<ShellShape, ShellShape, '', ShellEvent, {}, HostNet>['on']>;

/** What every one of them is given */
export type ShellHandlerScope = EventScope<ShellShape, '', ShellEvent, HostNet>;

/** What the state asks of the runtime around it (`shell.ts`), which holds the surfaces it runs */
export interface ShellRuntimeBridge {
  /** What the shell holds; nothing once it is stopped */
  data(): Read<ShellContext> | undefined;
  isConnected(): boolean;
  hasSurface(ref: string): boolean;
  surfaceData: SurfaceData;
}

/** The surfaces a window has: which are registered, and which of their packs' frontends this window accepted */
type AcceptedSurfaces = Read<Pick<ShellContext, 'surfaceIds' | 'acceptedPackRuntimes'>>;

/** Whether a pack frontend may still add surfaces: none loaded yet, or a load running or queued */
export function packFrontendsPending(
  context: Readonly<Pick<ShellContext, 'packFrontendsLoaded' | 'packLoadRunning' | 'packLoadQueued'>>,
): boolean {
  return !context.packFrontendsLoaded || context.packLoadRunning || context.packLoadQueued;
}

/** Why a view can't be opened, as a person is told */
const TURNED_OFF = "The view's pack is turned off. You can turn it on in Settings → Installed packs.";
const NOT_PROVIDED = 'No installed pack has this view.';

export type ShellScope = ReturnType<typeof createShellScope>;

export function createShellScope(options: ShellOptions, runtime: ShellRuntimeBridge) {
  const { packs, catalog, client } = options;

  /** The registered surface at `ref`, once the frontend that brought it is the one this window accepted */
  const currentSurface = ({ surfaceIds, acceptedPackRuntimes }: AcceptedSurfaces, ref: string): Surface | undefined => {
    const bindings = packs.surfaceBindings();
    const binding = bindings.get(ref);
    const accepted = getEligibleSurface(catalog, bindings, ref);
    if (!accepted || !surfaceIds.includes(accepted.id)) return undefined;
    if (binding?.registrationId !== undefined && acceptedPackRuntimes[binding.packId] !== binding.registrationId) {
      return undefined;
    }
    return accepted;
  };

  const defaultSurfaceId = (accepted: AcceptedSurfaces): string | null => {
    const declaration = selectDefaultSurfaceDeclaration(catalog);
    return (declaration && currentSurface(accepted, declaration.featureRef)?.id) ?? null;
  };

  /** Why no pack will bring the surface, or nothing while one may */
  const unavailable = (ref: string): string | undefined => {
    const declaration = selectSurfaceDeclaration(catalog, ref);
    if (declaration?.origin === 'native') return declaration.enabled === true ? undefined : TURNED_OFF;
    if (catalog.status() !== 'ready') return catalog.status() === 'loading' ? undefined : NOT_CONNECTED;
    if (!declaration) return NOT_PROVIDED;
    if (declaration.origin === 'source') return "The view's pack isn't installed.";
    if (declaration.enabled !== true) return TURNED_OFF;
  };

  /**
   * Says a request for a surface can't be met: to the entity open that made it, or else to the user.
   *
   * Opening and sending are each refused at once or after waiting for pack frontends, and this writes every one of
   * those, so the wording can't differ by which branch the app happened to take.
   */
  const refuse = (
    { tell, child }: Pick<ShellHandlerScope, 'tell' | 'child'>,
    request: SurfaceRequest,
    why = unavailable(request.surface),
  ): void => {
    const { surface, select, entityToken } = request;
    const declaration = selectSurfaceDeclaration(catalog, surface)?.declaration;
    const detail = why ?? (declaration ? "The view couldn't be loaded." : NOT_PROVIDED);
    const suffix = senderSuffix(request);
    if (entityToken) {
      tell(child('entityOpening'), { type: 'REFUSED', token: entityToken, detail });
    } else {
      tell(
        { peer: 'shellNotify' },
        {
          type: 'ERROR',
          title: `Couldn't ${select ? 'open' : 'reach'} ${declaration?.label ?? surface}`,
          detail: `${detail}${suffix && ` Requested${suffix}.`}`,
        },
      );
    }
  };

  const entityOpening: EntityOpeningOptions = {
    client,
    catalog,
    bindings: () => packs.surfaceBindings(),
    isConnected: () => runtime.isConnected(),
    hasSurface: (ref) => runtime.hasSurface(ref),
  };

  /**
   * Whether a new person can be welcomed, which only a main window does. The letter onboarding starts with is a pack's, and
   * nobody gets past one that isn't there. While frontends load it may still come
   */
  const mayWelcome = (context: Parameters<typeof packFrontendsPending>[0] & Pick<ShellContext, 'ownsLastActiveSurface'>): boolean =>
    context.ownsLastActiveSurface && (packFrontendsPending(context) || packs.getAppExtension('welcome') !== undefined);

  return { ...options, runtime, entityOpening, currentSurface, defaultSurfaceId, unavailable, refuse, mayWelcome };
}
