import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeSettings } from '@apackdev/sdk/testing';
import { startAppearance } from '../../src/boot/appearance.ts';

/** The theme a window is drawn in: what it starts with, and what it follows */
let machinePrefersLight = false;
let machineChanged: (() => void) | undefined;
let stop: (() => void) | undefined;

beforeEach(() => {
  machinePrefersLight = false;
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query === '(prefers-color-scheme: light)' && machinePrefersLight;
    },
    addEventListener: (_type: string, listener: () => void) => (machineChanged = listener),
    removeEventListener: () => (machineChanged = undefined),
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  stop?.();
  stop = undefined;
});

const theme = () => document.documentElement.dataset.theme;
const app = (appearance: string) => ({ app: { appearance } });

describe('the theme of a window', () => {
  it('is dark before any setting is known', () => {
    stop = startAppearance(fakeSettings());
    expect(theme()).toBe('dark');
  });

  it('follows the setting as it arrives and as it changes', () => {
    const settings = fakeSettings();
    stop = startAppearance(settings);
    settings.set(app('light'));
    expect(theme()).toBe('light');
    settings.set(app('dark'));
    expect(theme()).toBe('dark');
  });

  it("starts in the last window's theme, so nothing is drawn twice", () => {
    startAppearance(fakeSettings(app('light')))();
    delete document.documentElement.dataset.theme;

    stop = startAppearance(fakeSettings());
    expect(theme()).toBe('light');
  });

  it("follows the machine when the setting is the system's, and not otherwise", () => {
    const settings = fakeSettings();
    stop = startAppearance(settings);
    settings.set(app('system'));
    expect(theme()).toBe('dark');
    machinePrefersLight = true;
    machineChanged?.();
    expect(theme()).toBe('light');
    settings.set(app('dark'));
    machineChanged?.();
    expect(theme()).toBe('dark');
  });

  it('follows nothing once stopped', () => {
    const settings = fakeSettings();
    startAppearance(settings)();
    settings.set(app('light'));
    expect(theme()).toBe('dark');
    expect(machineChanged).toBeUndefined();
  });
});
