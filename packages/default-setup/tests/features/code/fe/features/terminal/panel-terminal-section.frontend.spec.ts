// The terminals under the panels: which of them is drawn, and who has the keys, over the real states of Code and the real
// pool. What each row of the list says and does is `terminal-list.frontend.spec.ts`'s.
import { expect, it } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import { terminalPool } from '#features/code/fe/utils/terminal-pool.ts';
import { rows, row } from '../../_support/on-screen.ts';
import { terminalInfo } from '../../_support/terminal-host.ts';
import { showOver } from '../../_support/terminals.ts';
import { views } from '../../_support/terminal-view.ts';

const { default: PanelTerminalSection } = await import('#features/code/fe/features/terminal/PanelTerminalSection.vue');

const FIRST = terminalInfo('panel-1', { customTitle: 'first' });
const SECOND = terminalInfo('panel-2', { customTitle: 'second' });

/** The section, open over these terminals, of which it shows the first */
async function opened(...terminals: (typeof FIRST)[]) {
  const h = await showOver(PanelTerminalSection, terminals);
  const fold = async () => {
    h.send({ type: 'TOGGLE_PANEL_TERMINAL' });
    await settle();
  };
  await fold();
  return { ...h, fold };
}

/**
 * A session is as large as every window that shows it has room for, so a section that is folded has to let go of the
 * terminal it drew: its broker then hears that it is off the screen (the pool's own cases), and fits it to the others.
 */
it('lets go of its terminal as it is folded', async () => {
  const { fold } = await opened(FIRST);
  expect(terminalPool.isShown(FIRST.id)).toBe(true);
  await fold();
  expect(terminalPool.isShown(FIRST.id)).toBe(false);
});

it('lets go of a terminal that is gone, closed in a tab, in another window or by its shell, and shows the next', async () => {
  const { list } = await opened(FIRST, SECOND);
  await list(SECOND);
  expect(terminalPool.isShown(FIRST.id)).toBe(false);
  expect(terminalPool.isShown(SECOND.id)).toBe(true);
  await list();
  expect(terminalPool.isShown(SECOND.id)).toBe(false);
  expect(document.body.textContent).toContain('No terminal selected');
});

/**
 * What a terminal is mounted in is a child of the element that the menu around it copies, since a template ref on that
 * element is bound for the first instance of a component in the process and no later one.
 */
it('draws again as it is mounted again, as after a reload of the pack', async () => {
  const { hide, show } = await opened(FIRST);
  hide();
  expect(terminalPool.isShown(FIRST.id)).toBe(false);
  await show();
  expect(terminalPool.isShown(FIRST.id)).toBe(true);
});

it('gives the keys to the terminal that is pressed in the list, and to none that is drawn for another reason', async () => {
  const { fold } = await opened(FIRST, SECOND);
  const timesFocused = ({ session }: typeof FIRST) => views.findLast((view) => session!.startsWith(`${view.session}-`))!.focused;
  expect(rows('Terminals')).toEqual(['first', 'second']);
  expect(timesFocused(FIRST), 'it was drawn as the section was').toBe(0);

  const pressSecond = async () => {
    row('Terminals', 'second').click();
    await settle();
  };
  await pressSecond();
  expect([timesFocused(FIRST), timesFocused(SECOND)]).toEqual([0, 1]);
  await pressSecond();
  expect(timesFocused(SECOND), 'it is drawn already').toBe(2);

  // What is pressed to fold the section takes the keys
  (document.activeElement as HTMLElement).blur();
  await fold();
  await fold();
  expect(terminalPool.isShown(SECOND.id)).toBe(true);
  expect(timesFocused(SECOND), 'opening the section asks for nobody').toBe(2);
});
