// The surfaces beside the window: opened, shown and hidden, and each one's own menu
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h, reactive } from 'vue';
import { HOST, type SurfaceNavigationItem, type WindowAttention } from '@apackdev/host/fe';
import { resolveName } from '@apackdev/sdk/define';
import { byRole, mount, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import { useGestureKeys } from '@apackdev/ui/composables/useGestureKeys';
import Toolbar from '@/views/layout/Toolbar.vue';

vi.mock('@/views/settings/contextual-help', () => ({ useContextualHelp: () => ({ hasHelp: () => false, openFeatureHelp: () => {} }) }));
vi.mock('@/runtime/settings', () => ({ useHasSettings: () => (ref: string) => ref === 'fixture/notes' }));

const popout = vi.fn();
beforeEach(() => {
  // Chromium asks for the menu of Shift+F10 itself everywhere but there
  vi.stubGlobal('navigator', { platform: 'MacIntel' });
  vi.stubGlobal('electronAPI', { surfaces: { popout } });
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const surface = (id: string, more: Partial<SurfaceNavigationItem> = {}): SurfaceNavigationItem => ({
  id: resolveName(id, 'fixture'),
  label: id,
  description: `What ${id} is for`,
  visible: true,
  loaded: true,
  ...more,
});

const WAITS: WindowAttention = {
  id: '1',
  key: 'fixture/notes/1',
  from: 'fixture/notes',
  reason: 'question',
  title: 'The plan',
  since: Date.now(),
  open: { type: 'SHOW' },
};

/** The toolbar in a window that does what it asks, and what it asked */
async function draw(...surfaces: SurfaceNavigationItem[]) {
  const shown = reactive(surfaces);
  const asked: unknown[][] = [];
  await mount({
    setup() {
      useGestureKeys();
      return () =>
        h(Toolbar, {
          surfaces: shown,
          activeSurface: surface('notes'),
          attention: [WAITS],
          attentionProblems: [],
          searchShortcut: 'cmd+k',
          onSearch: () => asked.push(['search']),
          onOpenAttention: (key: string) => asked.push(['open attention', key]),
          onSelectSurface: (id: string) => asked.push(['select', id]),
          onOpenSurface: (id: string) => asked.push(['open', id]),
          onSetVisible(id: string, visible: boolean) {
            asked.push([visible ? 'show' : 'hide', id]);
            shown.find((each) => each.id === id)!.visible = visible;
          },
        });
    },
  });
  return asked;
}
const buttons = () => [...document.querySelectorAll('nav button')].map((button) => button.getAttribute('aria-label'));
const rightClick = async (on: Element) => {
  on.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await settle();
};

it('selects a loaded surface, and opens one that is not through the shell, dimmed and labelled as such', async () => {
  const asked = await draw(surface('notes'), surface('code', { loaded: false }), surface('logs', { visible: false }));
  expect(buttons()).toEqual(['notes', 'code (not loaded yet)']);
  expect(byRole('button', 'notes').getAttribute('aria-current')).toBe('page');
  const isDimmed = (name: string) => byRole('button', name).classList.contains('opacity-50');
  expect([isDimmed('notes'), isDimmed('code (not loaded yet)')]).toEqual([false, true]);
  byRole('button', 'notes').click();
  byRole('button', 'code (not loaded yet)').click();
  expect(asked).toEqual([
    ['select', 'fixture/notes'],
    ['open', 'fixture/code'],
  ]);
});

it('has the search across everything over the surfaces, with the keys that do the same', async () => {
  const asked = await draw(surface('notes'));
  const search = byRole('button', 'Search everything');
  expect(search.getAttribute('aria-keyshortcuts')).toBe('Meta+K');
  search.click();
  expect(asked).toEqual([['search']]);
});

it('has what needs the person beside it, whichever surface is open', async () => {
  const asked = await draw(surface('notes'));
  byRole('button', 'Needs you: 1 waiting').click();
  await settle();
  document.querySelector<HTMLElement>('[role="dialog"] li button')!.click();
  await settle();
  expect(asked).toEqual([['open attention', WAITS.key]]);
});

it('pops a surface out, and hides it, from the keyboard', async () => {
  const asked = await draw(surface('notes'), surface('code'));
  byRole('button', 'code').focus();
  await press('Enter', { metaKey: true });
  expect(popout).toHaveBeenCalledExactlyOnceWith('fixture/code', 'code');

  await press('F10', { shiftKey: true });
  await settle();
  byRole('menuitem', 'Hide code').focus();
  await press('Enter');
  await settle();
  expect(asked).toEqual([['hide', 'fixture/code']]);
  expect(buttons()).toEqual(['notes']);
});

it('leads to the settings of a surface that has some', async () => {
  await draw(surface('notes'), surface('code'));
  const offered = async (name: string) => {
    await rightClick(byRole('button', name));
    const rows = [...document.querySelectorAll('[role="menuitem"]')].map((row) => row.textContent?.trim());
    await press('Escape');
    await settle();
    return rows;
  };
  expect(await offered('notes')).toEqual(['Open in new window', 'Hide notes', 'notes settings']);
  expect(await offered('code')).toEqual(['Open in new window', 'Hide code']);
});

it('leaves the settings where they are, which is the way back to everything hidden', async () => {
  await draw(surface('notes'), surface('settings', { id: HOST.settings, isPinned: true }));
  await rightClick(byRole('button', 'settings'));
  expect([...document.querySelectorAll('[role="menuitem"]')].map((row) => row.textContent?.trim())).toEqual(['Open in new window']);
  await press('Escape');
  await settle();
  await rightClick(document.querySelector('nav')!);
  expect(byRole('menuitemcheckbox', 'settings').hasAttribute('data-disabled')).toBe(true);
});

it('shows and hides one surface after another in one go', async () => {
  const asked = await draw(surface('notes'), surface('code'), surface('logs', { visible: false }));
  await rightClick(document.querySelector('nav')!);
  const row = (name: string) => byRole('menuitemcheckbox', name);
  expect(['notes', 'code', 'logs'].map((name) => row(name).getAttribute('aria-checked'))).toEqual(['true', 'true', 'false']);
  row('code').click();
  await settle();
  row('logs').click();
  await settle();
  expect(asked).toEqual([
    ['hide', 'fixture/code'],
    ['show', 'fixture/logs'],
  ]);
  expect(['notes', 'code', 'logs'].map((name) => row(name).getAttribute('aria-checked'))).toEqual(['true', 'false', 'true']);
});
