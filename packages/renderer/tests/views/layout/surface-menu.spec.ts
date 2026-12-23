// The menu beside a surface's title, in the window's titlebar and in a pop-out's
import '../../../../apack-ui/tests/_support/browser.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContextMenuItem } from '@apackdev/sdk/fe';
import { fakePrompts, startFeTestRuntime } from '@apackdev/sdk/testing/fe';
import { byRole, mount, press, settle, unmountAll } from '../../../../apack-ui/tests/_support/mount.ts';
import CanvasArea from '@/views/layout/CanvasArea.vue';
import PopoutTitlebar from '@/views/layout/PopoutTitlebar.vue';

const items: ContextMenuItem[] = [
  { label: 'Pin', event: { type: 'PIN' } },
  { label: 'Delete', event: { type: 'DELETE' }, confirm: 'Delete “Groceries”?' },
];

let agrees: boolean;
let prompts: ReturnType<typeof fakePrompts>;
let stopHost: () => void;
const chosen = vi.fn();
beforeEach(() => {
  prompts = fakePrompts({ confirm: () => agrees });
  stopHost = startFeTestRuntime({ prompts });
});
afterEach(() => {
  unmountAll();
  stopHost();
  chosen.mockClear();
});

describe.each([
  ['the window', CanvasArea],
  ['a pop-out', PopoutTitlebar],
])('the surface menu of %s', (_name, titlebar) => {
  const choose = async (label: string) => {
    await mount(titlebar, { label: 'Notes', breadcrumbs: [{ label: 'Notes' }], menuItems: items, onMenuAction: chosen });
    byRole('button', 'Surface menu').focus();
    await press('Enter');
    await settle();
    byRole('menuitem', label).focus();
    await press('Enter');
    await settle();
  };

  it('sends what was chosen', async () => {
    await choose('Pin');
    expect(chosen).toHaveBeenCalledExactlyOnceWith({ type: 'PIN' });
    expect(prompts.confirmations).toEqual([]);
  });

  it.each([true, false])('asks first where the item says so, and sends it once agreed to: %s', async (agreed) => {
    agrees = agreed;
    await choose('Delete');
    expect(prompts.confirmations).toMatchObject([{ title: 'Delete “Groceries”?', action: 'Delete', danger: true }]);
    expect(chosen.mock.calls).toEqual(agreed ? [[{ type: 'DELETE' }]] : []);
  });
});
