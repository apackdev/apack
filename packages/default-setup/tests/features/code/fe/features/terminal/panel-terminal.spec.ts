// Which terminal the panel shows, and whether the user can see it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aTerminal, startCode } from '../../_support/code-surface.ts';

vi.mock('#features/code/fe/utils/terminal-pool.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#features/code/fe/utils/terminal-pool.ts')>()),
  terminalPool: { dispose: vi.fn(), syncProcesses: vi.fn(), disposeAll: vi.fn(), setCopyOnSelect: vi.fn(), setViewSettings: vi.fn() },
}));

const running: Array<{ stop(): void }> = [];
const start = async () => {
  const h = await startCode();
  running.push(h);
  return h;
};

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  for (const h of running.splice(0)) h.stop();
});

const closed = (h: Awaited<ReturnType<typeof start>>, terminalId: string) =>
  h.tell('terminal', { type: 'terminal.CLOSED', data: { terminalId } });

describe('the terminal the panel shows next', () => {
  it('is never the one that just closed', async () => {
    const h = await start();
    await h.listTerminals('t-1', 't-2');
    h.send({ type: 'SELECT_PANEL_TERMINAL', terminalId: 't-1' });

    closed(h, 't-1');

    expect(h.data().panelTerminal.id, 'the dead terminal is not a terminal to show').toBe('t-2');
  });

  it('is nothing at all when the one that closed was the only one', async () => {
    const h = await start();
    await h.listTerminals('t-1');
    h.send({ type: 'SELECT_PANEL_TERMINAL', terminalId: 't-1' });

    closed(h, 't-1');

    expect(h.data().panelTerminal.id).toBeUndefined();
  });

  it('is left alone when some other terminal closed', async () => {
    const h = await start();
    await h.listTerminals('t-1', 't-2');
    h.send({ type: 'SELECT_PANEL_TERMINAL', terminalId: 't-2' });

    closed(h, 't-1');

    expect(h.data().panelTerminal.id).toBe('t-2');
  });

  it('is none that is in a tab, and the one it was left on when the window starts again', async () => {
    const h = await start();
    await h.listTerminals('t-1', 't-2', 't-3');
    h.send({ type: 'SELECT_PANEL_TERMINAL', terminalId: 't-1' });
    h.send({ type: 'OPEN_TERMINAL_IN_TAB', terminalId: 't-1' });
    expect(h.data().panelTerminal.id).toBe('t-2');
    h.send({ type: 'SELECT_PANEL_TERMINAL', terminalId: 't-3' });
    h.send({ type: 'TOGGLE_PANEL_TERMINAL' });
    h.stop();

    const again = await start();
    await again.listTerminals('t-1', 't-2', 't-3');
    expect(again.data().panelTerminal).toEqual({ id: 't-3', isExpanded: true });
  });
});

describe('a terminal routed to the panel', () => {
  it('shows the panel, since a terminal the user cannot see is not one they asked for', async () => {
    const h = await start();
    // No target: the panel is where a create goes unless a tab was asked for
    h.tell('terminal', { type: 'terminal.CREATE', cwd: '/repo' });

    await h.latestAsk('CREATE').answer(aTerminal('t-1'));

    expect(h.data().panelTerminal).toEqual({ id: 't-1', isExpanded: true });
  });

  it('does not touch the panel when a tab was asked for', async () => {
    const h = await start();
    await h.openTerminal('t-1');

    expect(h.tab('t-1').kind).toBe('terminal');
    expect(h.data().panelTerminal).toEqual({ isExpanded: false });
  });
});
