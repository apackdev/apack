// Something a person opened over the window, for a spec of what is drawn beneath it meanwhile
import { settles } from '@apackdev/sdk/testing';
import { byRole, mount } from '@apackdev/sdk/testing/fe';
import Popover from '@apackdev/ui/design/Popover';
import { h } from 'vue';
import { expect } from 'vitest';

/** Opens a popover, whose row has the keys then. It closes once something else takes them */
export async function openPopover(): Promise<{ hasKeys(): boolean }> {
  await mount({
    setup: () => () =>
      h(Popover, { label: 'Over the window' }, { trigger: () => h('button', 'Open over the window'), default: () => h('button', 'A row') }),
  });
  byRole('button', 'Open over the window').click();
  const hasKeys = () => document.activeElement?.closest('[role="dialog"]')?.getAttribute('aria-label') === 'Over the window';
  await settles(() => expect(hasKeys()).toBe(true));
  return { hasKeys };
}
