/**
 * @internal What every script finds under `services` before any pack adds to it, which no pack may name a service of its own
 * like. `HostServices` says what each is, and `services/index.ts` holds the two to each other. It is a module of its own for
 * the checks that a window's code also reaches.
 */
export const _HOST_SERVICE_NAMES = [
  'logger',
  'emitter',
  'settings',
  'onboarding',
  'runHistory',
  'inference',
  'secrets',
  'terminal',
] as const;
