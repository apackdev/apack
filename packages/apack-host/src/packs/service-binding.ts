import {
  _captureHostServices,
  type SecretsAdmin,
  type SecretsService,
  type SettingsService,
  type PackServiceAccess,
} from '@apackdev/sdk/services';
import { errorMessage, isPlainObject } from '@apackdev/sdk/utils/pure';
import type { _packServiceSelection } from '@apackdev/pack-format';

type Selection = ReturnType<typeof _packServiceSelection>;
interface ProviderService {
  readonly generation: object;
  readonly value: unknown;
}

/** What `service` offers, by name: its own members, and those of the class it is an instance of */
function membersOf(service: object): Map<string, PropertyDescriptor> {
  const members = new Map<string, PropertyDescriptor>();
  for (let from: object | null = service; from && from !== Object.prototype; from = Object.getPrototypeOf(from)) {
    for (const [name, member] of Object.entries(Object.getOwnPropertyDescriptors(from))) {
      if (name !== 'constructor' && !members.has(name)) members.set(name, member);
    }
  }
  return members;
}

/**
 * A service as a pack holds it: a record of its functions, each of which throws once `check` does. A call that has
 * started goes on to its end, whatever becomes of the pack. A value it offers beside them is read when it is asked for.
 */
function guarded(service: object, check: () => void): object {
  if (typeof service === 'function') {
    return (...args: unknown[]) => {
      check();
      return Reflect.apply(service, undefined, args);
    };
  }
  const record = {};
  for (const [name, member] of membersOf(service)) {
    Object.defineProperty(record, name, {
      enumerable: true,
      ...(typeof member.value === 'function'
        ? {
            value: (...args: unknown[]) => {
              check();
              return Reflect.apply(Reflect.get(service, name) as (...args: unknown[]) => unknown, service, args);
            },
          }
        : {
            get: () => {
              check();
              const value: unknown = Reflect.get(service, name);
              return typeof value === 'function' || isPlainObject(value) ? guarded(value, check) : value;
            },
          }),
    });
  }
  return Object.freeze(record);
}

/** The registered packs' repositories, each found when it is asked for: a pack may register after this one was bound */
function guardedRepositories(repositories: object, check: () => void): object {
  return new Proxy(
    {},
    {
      get(_, name) {
        if (typeof name !== 'string') return undefined;
        check();
        return guarded(Reflect.get(repositories, name) as object, check);
      },
    },
  );
}

/** One admitted caller owns authority and subscriptions, including when its generated hook misbehaves. */
export function createPackServiceBinding({
  caller,
  selection,
  provider,
  overrides,
  bind,
}: {
  caller: string;
  selection: Selection;
  overrides?: ReadonlyMap<string, unknown>;
  provider: (packId: string, name: string) => ProviderService | undefined;
  bind: (access: PackServiceAccess) => () => void;
}) {
  const host = _captureHostServices();
  let status: 'pending' | 'active' | 'revoked' = 'pending';
  const subscriptions = new Set<() => void>();
  const live = () => status === 'active' && host.current();
  const assertCaller = () => {
    if (!live())
      throw new Error(
        `Pack "${caller}" services ${status === 'pending' ? 'are unavailable until the host accepts this runtime' : status === 'revoked' ? 'have been revoked' : 'belong to a retired runtime or host'}`,
      );
  };
  const settings = (): SettingsService => {
    assertCaller();
    return host.get('settings') as SettingsService;
  };
  // A pack's settings write commits as a unit of its own, nested in the step that made it when there is one
  const packSettings: SettingsService = {
    get: (target) => settings().get(target),
    set: (target, path, value, condition) => host.ears().transact(() => settings().set(target, path, value, condition)),
    reset: (target, path) => host.ears().transact(() => settings().reset(target, path)),
    onChange(listener) {
      const stop = settings().onChange((change) => {
        if (live()) listener(change);
      });
      const unsubscribe = () => {
        if (subscriptions.delete(unsubscribe)) stop();
      };
      subscriptions.add(unsubscribe);
      return unsubscribe;
    },
  };
  // The host's secrets bound to this caller, one per host binding, so a provider check sees the same value each time
  const ownSecrets = new WeakMap<SecretsAdmin, SecretsService>();
  const boundToCaller = (name: string, value: unknown): unknown => {
    if (name !== 'secrets' || value === undefined) return value;
    const admin = value as SecretsAdmin;
    let bound = ownSecrets.get(admin);
    if (!bound) ownSecrets.set(admin, (bound = admin.forPack(caller)));
    return bound;
  };
  const createServices = (attributed?: ReturnType<typeof host.forAction>) => {
    const resolve = (packId: string, name: string): ProviderService | undefined => {
      const source =
        packId === 'host'
          ? {
              generation: host,
              value: boundToCaller(name, attributed && Object.hasOwn(attributed, name) ? Reflect.get(attributed, name) : host.get(name)),
            }
          : provider(packId, name);
      return source && { generation: source.generation, value: overrides?.has(name) ? overrides.get(name) : source.value };
    };
    const supplied = Object.create(null) as Record<string, unknown>;
    const handles = new Map<string, { generation: object; value: unknown; facade: unknown }>();
    for (const { packId, name, ref } of selection) {
      Object.defineProperty(supplied, name, {
        enumerable: true,
        get() {
          assertCaller();
          if (packId === 'host' && name === 'settings') return packSettings;
          const source = resolve(packId, name);
          if (!source || source.value === undefined)
            throw new Error(`Pack "${caller}" consumes "${ref}", but provider "${packId}" is not ready`);
          const cached = handles.get(ref);
          if (cached?.generation === source.generation && cached.value === source.value) return cached.facade;
          const check = () => {
            assertCaller();
            const next = resolve(packId, name);
            if (!next || next.generation !== source.generation || next.value !== source.value) {
              throw new Error(`Pack "${caller}" service "${ref}" belongs to a retired provider runtime`);
            }
          };
          const facade =
            ref === 'host/repository' ? guardedRepositories(source.value as object, check) : guarded(source.value as object, check);
          handles.set(ref, { ...source, facade });
          return facade;
        },
      });
    }
    return new Proxy(Object.freeze(supplied), {
      get(target, key, receiver) {
        // JS serialization and promise assimilation probe these without requesting a service.
        if (typeof key === 'string' && !Object.hasOwn(target, key) && key !== 'then' && key !== 'toJSON') {
          assertCaller();
          throw new Error(`Pack "${caller}" has not selected service "${key}"; declare its reference in consumes.services`);
        }
        return Reflect.get(target, key, receiver);
      },
    });
  };
  const revoke = (): string[] => {
    status = 'revoked';
    const failures: string[] = [];
    for (const stop of subscriptions) {
      try {
        stop();
      } catch (error) {
        failures.push(errorMessage(error));
      }
    }
    return failures;
  };
  const servicesForAction = (label: string) => {
    assertCaller();
    return createServices(host.forAction({ from: caller, via: `action:${label}` }));
  };
  let cleanup: () => void;
  try {
    cleanup = bind(Object.freeze({ services: createServices(), servicesForAction }));
    if (typeof cleanup !== 'function') throw new Error('Pack service binding must return cleanup');
  } catch (error) {
    revoke();
    throw error;
  }
  return {
    servicesForAction,
    activate(): void {
      if (status !== 'pending') throw new Error('Only a pending service binding can be accepted');
      status = 'active';
    },
    dispose(): string[] {
      if (status === 'revoked') return [];
      const failures = revoke();
      try {
        cleanup();
      } catch (error) {
        failures.push(errorMessage(error));
      }
      return failures;
    },
  };
}
