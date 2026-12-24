// The window's shell over what the window has: the panel sizes the user set, from localStorage, where a saved value it can't
// read leaves the window on the defaults rather than failing the shell and the window with it, and the preload's bridge.
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@/transport/client', () => ({
  feClient: {
    tell: () => {},
    ask: () => () => {},
    subscribe: () => () => {},
    packClientReady: () => Promise.resolve(),
    entityExists: () => Promise.resolve(true),
    describeConnection: () => Promise.resolve(''),
    watchView: () => () => {},
  },
}));
vi.mock('@/adapters/pack-frontends', () => ({ packFrontendIO: { importModule: vi.fn(), styles: { prepare: vi.fn(), remove: vi.fn() } } }));

const { createAppShell } = await import('@/runtime/shell');

const PANEL_SIZES_KEY = 'apack-panel-sizes';

afterEach(() => localStorage.removeItem(PANEL_SIZES_KEY));

const openedPanelSizes = () => {
  const shell = createAppShell({ ownsLastActiveSurface: false }).start();
  const { panelSizes } = shell.read()!.data;
  shell.stop();
  return panelSizes;
};

it('opens with the panel sizes the user set', () => {
  localStorage.setItem(PANEL_SIZES_KEY, JSON.stringify({ canvasHeight: 70 }));
  expect(openedPanelSizes()).toMatchObject({ canvasHeight: 70, inspectionWidth: 448 });
});

it('hears of the notification that was clicked', () => {
  let click!: (key: string) => void;
  const onOpen = (clicked: typeof click) => {
    click = clicked;
    return () => {};
  };
  vi.stubGlobal('electronAPI', { attention: { set() {}, onOpen } });
  const shell = createAppShell({ ownsLastActiveSurface: false }).start();
  click('memo-pack/memos/a');
  expect(shell.read()!.data.wantedAttention).toBe('memo-pack/memos/a');
  shell.stop();
  vi.unstubAllGlobals();
});

it("opens with the defaults when the saved sizes aren't JSON", () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  localStorage.setItem(PANEL_SIZES_KEY, '{not json');

  expect(openedPanelSizes()).toMatchObject({ canvasHeight: 50, inspectionWidth: 448 });
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('Ignoring unreadable panel sizes'));
  warn.mockRestore();
});
