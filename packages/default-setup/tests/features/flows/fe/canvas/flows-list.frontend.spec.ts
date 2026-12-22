import { afterEach, expect, it, vi } from 'vitest';
import FlowsList from '#features/flows/fe/canvas/components/FlowsList.vue';
import { button, mount, press, unmountAll } from '../../../../_support/page.ts';

afterEach(unmountAll);

it('the arrows walk the flows, and Enter opens the one with the focus', async () => {
  const flows = ['First', 'Second', 'Third'].map((label) => ({ id: `Flow-${label}`, label }));
  const open = vi.fn();
  await mount(FlowsList, { flows, onFlowClick: open });
  button('First').focus();

  await press('ArrowDown');
  await press('ArrowDown');
  await press('ArrowDown');
  expect(document.activeElement).toBe(button('Third'));

  await press('ArrowUp');
  await press('Enter');
  expect(open).toHaveBeenCalledOnce();
  expect(open.mock.calls[0][0]).toBe(flows[1]);
});
