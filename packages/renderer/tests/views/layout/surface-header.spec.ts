// The strip along the top of a window: where in its surface it is, and the menu beside that
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import type { ContextMenuItem } from '@apackdev/sdk/fe';
import { byRole, fakePrompts, mount, press, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import SurfaceHeader from '@/views/layout/SurfaceHeader.vue';

const items: ContextMenuItem[] = [
  { label: 'Pin', event: { type: 'PIN' } },
  { label: 'Archived', event: { type: 'ARCHIVED' }, isActive: true, separator: true },
  { label: 'Delete', event: { type: 'DELETE' }, confirm: 'Delete “Groceries”?' },
];

let agrees: boolean;
let prompts: ReturnType<typeof fakePrompts>;
let stopHost: () => void;
const chosen = vi.fn();
const crumbClicked = vi.fn();
beforeEach(() => {
  prompts = fakePrompts({ confirm: () => agrees });
  stopHost = startFeTestRuntime({ prompts });
});
afterEach(() => {
  unmountAll();
  stopHost();
  vi.clearAllMocks();
});

const draw = (more: object = {}) =>
  mount(SurfaceHeader, {
    breadcrumbs: [{ label: 'Notes' }, { label: 'Groceries', target: 'note', info: { id: 'n1' } }],
    menuItems: items,
    onMenuAction: chosen,
    onCrumbClick: crumbClicked,
    ...more,
  });

it('goes to any of the places the surface is within, and says which is open', async () => {
  await draw();
  expect(byRole('button', 'Groceries').getAttribute('aria-current')).toBe('page');
  expect(byRole('button', 'Notes').hasAttribute('aria-current')).toBe(false);
  byRole('button', 'Groceries').click();
  expect(crumbClicked).toHaveBeenCalledExactlyOnceWith('note', { id: 'n1' });
});

it('has no menu where the surface has none', async () => {
  await draw({ menuItems: [] });
  expect(() => byRole('button', 'Surface menu')).toThrow('0 elements');
});

it('moves the window, but not while the menu is open, which a press on it closes', async () => {
  await draw();
  const header = document.querySelector('header')!;
  expect(header.className).toContain('window-drag');
  byRole('button', 'Surface menu').focus();
  await press('Enter');
  await settle();
  expect(header.className).not.toContain('window-drag');
  await press('Escape');
  await settle();
  expect(header.className).toContain('window-drag');
});

describe('the menu', () => {
  const choose = async (label: string) => {
    byRole('button', 'Surface menu').focus();
    await press('Enter');
    await settle();
    byRole('menuitem', label).focus();
    await press('Enter');
    await settle();
  };

  it('sends what was chosen', async () => {
    await draw();
    await choose('Pin');
    expect(chosen).toHaveBeenCalledExactlyOnceWith({ type: 'PIN' });
    expect(prompts.confirmations).toEqual([]);
  });

  it.each([true, false])('asks first where the item says so, and sends it once agreed to: %s', async (agreed) => {
    agrees = agreed;
    await draw();
    await choose('Delete');
    expect(prompts.confirmations).toMatchObject([{ title: 'Delete “Groceries”?', action: 'Delete', danger: true }]);
    expect(chosen.mock.calls).toEqual(agreed ? [[{ type: 'DELETE' }]] : []);
  });

  it('says which keys do the same as a row', async () => {
    await draw({ menuItems: [{ label: 'Side panel', shortcut: 'cmd+b', event: { type: 'TOGGLE' } }] });
    byRole('button', 'Surface menu').focus();
    await press('Enter');
    await settle();
    expect(document.querySelector('[role="menuitem"]')!.getAttribute('aria-keyshortcuts')).toMatch(/\+B$/);
  });

  it('is opened by a right click on the breadcrumbs too, and shows what is on', async () => {
    await draw();
    byRole('button', 'Groceries').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await nextTick();
    await settle();
    expect(byRole('menuitemcheckbox', 'Archived').getAttribute('aria-checked')).toBe('true');
  });
});
