// What a shipped action is handed, for the specs that call one themselves. Goes with `src/content/actions`
import { servicesForAction, type Services } from '../../src/replaced/services.ts';

/** Looked up at each use: every test has an app of its own */
export const services: Services = new Proxy({} as Services, {
  get: (_none, name) => Reflect.get(servicesForAction('spec'), name) as unknown,
});
