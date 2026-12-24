// The driver over a page that is this process: what it runs in the page runs here, on a shell of the case's own.
import type { Page } from '@playwright/test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppDriver } from '../../src/testing/index.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A window with these surfaces, whose shell opens one it has and passes over any other, as the app's does */
function windowWith(...surfaces: string[]) {
  const data = { surfaceIds: surfaces, activeSurfaceId: surfaces[0] };
  const listeners = new Set<() => void>();
  const chosen: string[] = [];
  vi.stubGlobal('window', {
    applicationState: {
      read: () => ({ at: 'running.connected', data }),
      send: ({ surface }: { surface: string }) => {
        chosen.push(surface);
        if (data.surfaceIds.includes(surface)) data.activeSurfaceId = surface;
      },
      system: {
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
    },
  });
  vi.stubGlobal('document', { querySelector: (selector: string) => (selector.includes(`"${data.activeSurfaceId}"`) ? {} : null) });
  const page = {
    evaluate: async (run: (given: unknown) => unknown, given: unknown) => run(given),
    waitForFunction: async (holds: (given: unknown) => boolean, given: unknown) => {
      if (!holds(given)) throw new Error('Timeout 30000ms exceeded');
    },
  } as unknown as Page;
  return {
    app: createAppDriver(page, '/none'),
    chosen,
    bring: (surface: string) => {
      data.surfaceIds = [...data.surfaceIds, surface];
      for (const listener of listeners) listener();
    },
  };
}

describe('navigate()', () => {
  it('waits for a surface whose pack is still loading, and chooses it then', async () => {
    const { app, chosen, bring } = windowWith('host/settings');
    const there = app.navigate('my-pack/notes');
    await new Promise(setImmediate);
    expect(chosen).toEqual([]);
    bring('my-pack/notes');
    await there;
    expect(chosen).toEqual(['my-pack/notes']);
  });

  it('says which surfaces there are when that one never comes', async () => {
    vi.useFakeTimers();
    const { app, chosen } = windowWith('host/settings', 'my-pack/notes');
    const refused = expect(app.navigate('my-pack/gone')).rejects.toThrow(
      'no surface at my-pack/gone; the app has ["host/settings","my-pack/notes"]',
    );
    await vi.runAllTimersAsync();
    await refused;
    expect(chosen).toEqual([]);
  });
});
