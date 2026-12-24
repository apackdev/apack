/**
 * Minimal localStorage for FE code under test.
 *
 * Deliberately not jsdom: the only browser API these tests touch is
 * localStorage, and jsdom installs a TextEncoder whose Uint8Array comes from
 * another realm, which trips esbuild's `encode("") instanceof Uint8Array`
 * invariant during transform and fails collection. That happens before
 * setupFiles run, so it cannot be patched from here.
 */
if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map<string, string>();
  // FE code leaves out what only a browser has where there is no window, or none that can be listened on (the
  // threads surface follows the pointer for as long as it runs), so without these such a path would do nothing
  // here and no spec would say so. Node's global is not an EventTarget.
  // Recording nothing: a spec that cares about the listeners spies on them (or runs in jsdom, where this
  // branch is not taken at all).
  globalThis.window ??= globalThis as unknown as Window & typeof globalThis;
  const events = new EventTarget();
  globalThis.window.addEventListener ??= events.addEventListener.bind(events);
  globalThis.window.removeEventListener ??= events.removeEventListener.bind(events);
  globalThis.window.dispatchEvent ??= events.dispatchEvent.bind(events);
  globalThis.localStorage = {
    get length() {
      return store.size;
    },
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    key: (i: number) => [...store.keys()][i] ?? null,
  } as Storage;
}
// The pack's runtime on the harness: in-memory EARS, systems, services and steps, no app host
import { setupPackTests } from '@apackdev/testing/harness';
import pack from '../pack.ts';

await setupPackTests({ pack });
