// What the shell's handlers share: the state's shape, the frontends and declarations they look surfaces up in, and how a
// request for a surface that isn't here is refused. Each concern's handlers are a module of their own beside this one,
// written over a `ShellScope`; `machine.ts` puts them together.
import type { Def, EventScope, Read } from '@apackdev/state';
import type { Surface } from '@apackdev/sdk/fe';
import { senderSuffix } from '@apackdev/sdk/events';
import { getEligibleSurface, selectDefaultSurfaceDeclaration, selectSurfaceDeclaration } from '../../../fe/surface-selection.ts';
import type { HostNet } from '../../../state.ts';
import type { ApplicationAsks } from '../asks.ts';
import type { EntityOpeningOptions, EntityOpeningState } from './entity-opening.ts';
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
  afterExternalStep(): void;
}

/** The surfaces a window has: which are registered, and which of their packs' frontends this window accepted */
type AcceptedSurfaces = Read<Pick<ShellContext, 'surfaceIds' | 'acceptedPackRuntimes'>>;

/** Whether a pack frontend may still add surfaces: none loaded yet, or a load running or queued */
export function packFrontendsPending(
  context: Readonly<Pick<ShellContext, 'packFrontendsLoaded' | 'packLoadRunning' | 'packLoadQueued'>>,
): boolean {
  return !context.packFrontendsLoaded || context.packLoadRunning || context.packLoadQueued;
}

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
    if (declaration?.origin === 'native') return declaration.enabled === true ? undefined : `The pack providing "${ref}" is disabled.`;
    if (catalog.status() !== 'ready') return catalog.status() === 'loading' ? undefined : 'Surface declarations are unavailable.';
    if (!declaration) return `No surface is declared at "${ref}".`;
    if (declaration.origin === 'source') return `The pack providing "${ref}" is not installed.`;
    if (declaration.enabled !== true) return `The pack providing "${ref}" is disabled.`;
  };

  /**
   * Says a request for a surface can't be met: to the entity open that made it, to the user, or, for an answer, which
   * nobody could act on, to the console.
   *
   * Opening and sending are each refused at once or after waiting for pack frontends, and this writes every one of
   * those, so the wording can't differ by which branch the app happened to take.
   */
  const refuse = (
    { tell, child }: Pick<ShellHandlerScope, 'tell' | 'child'>,
    request: SurfaceRequest,
    why = unavailable(request.surface),
  ): void => {
    const { surface, select, sender, entityToken, answering } = request;
    const notLoaded = `The surface "${surface}" could not be loaded.`;
    const suffix = senderSuffix(sender);
    if (entityToken) {
      tell(child('entityOpening'), { type: 'REFUSED', token: entityToken, detail: why ?? notLoaded });
    } else if (answering) {
      tell(
        { peer: 'shellNotify' },
        {
          type: 'WARN',
          args: [`[shell] Dropped an answer for "${surface}": no surface is registered there${suffix && `, answering${suffix}`}`],
        },
      );
    } else {
      const detail = why ?? (selectSurfaceDeclaration(catalog, surface) ? notLoaded : `No surface is declared at "${surface}".`);
      tell(
        { peer: 'shellNotify' },
        {
          type: 'ERROR',
          title: `Couldn't ${select ? 'open' : 'reach'} ${surface}`,
          detail: `${detail}${suffix && ` Sent${suffix}.`}`,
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
   * Whether a new person can be welcomed. The letter onboarding starts with is a pack's, and nobody gets past one that isn't
   * there. While frontends load it may still come
   */
  const mayWelcome = (context: Parameters<typeof packFrontendsPending>[0]): boolean =>
    packFrontendsPending(context) || packs.getAppExtension('welcome') !== undefined;

  return { ...options, runtime, entityOpening, currentSurface, defaultSurfaceId, unavailable, refuse, mayWelcome };
}
