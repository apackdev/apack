// The line over the terminals, under every panel of Code: what it makes, runs and closes, over the real states of Code.
import { expect, it, vi } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import TerminalsLine from '#features/code/fe/features/terminal/TerminalsLine.vue';
import type { PanelType } from '#features/code/fe/inbox.ts';
import { terminalPool } from '#features/code/fe/utils/terminal-pool.ts';
import { button, input, press } from '../../../../../_support/page.ts';
import { choose, openMenu } from '../../../../../_support/pointer.ts';
import { aTerminal, type CodeSurface } from '../../_support/code-surface.ts';
import { offered, pressButton, writeIn } from '../../_support/on-screen.ts';
import { showPanel, type PanelGiven } from '../../_support/panel.ts';

vi.mock('#features/code/fe/utils/terminal-pool.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#features/code/fe/utils/terminal-pool.ts')>()),
  terminalPool: {
    focus: vi.fn(),
    noteExit: vi.fn(),
    describe: vi.fn(),
    dispose: vi.fn(),
    disposeAll: vi.fn(),
    syncProcesses: vi.fn(),
    setCopyOnSelect: vi.fn(),
    setViewSettings: vi.fn(),
  },
}));

const DEV = { id: 'dev', label: 'Dev', command: 'npm run dev' };

type Terminals = Parameters<CodeSurface['listTerminals']>;

/** The line under a panel, with these terminals and one script. The person says yes to what they are asked */
async function show(terminals: Terminals = [], given: PanelGiven = {}, panel: PanelType = 'explorer') {
  const h = await showPanel(panel, TerminalsLine, { confirm: true, ...given, code: { terminalScripts: [DEV], ...given.code } });
  await h.listTerminals(...terminals);
  await settle();
  vi.mocked(terminalPool.focus).mockClear();
  return {
    ...h,
    /** What was typed, with the terminal it was typed into */
    typed: () => h.tellsOf('INPUT').map(({ event }) => [event.terminalId, event.data]),
    closed: () => h.asksOf('CLOSE').map(({ event }) => event.terminalId),
    questions: () => h.prompts.confirmations,
  };
}
const isOpen = () => button('Terminal').getAttribute('aria-expanded') === 'true';

it('folds the terminals away, and shows them again', async () => {
  await show(['a']);
  expect(isOpen()).toBe(false);
  await pressButton('Terminal');
  expect(isOpen()).toBe(true);
  await pressButton('Terminal');
  expect(isOpen()).toBe(false);
});

it('makes a terminal here, or on a target of the settings, and shows it once it is there', async () => {
  const h = await show([], { code: { terminalTargets: [{ id: 'devbox', label: 'staging', command: 'ssh devbox' }] } });
  await pressButton('New terminal');
  expect(h.latestAsk('CREATE').event).toMatchObject({ cwd: '/work/repo' });
  expect(isOpen(), 'there is nothing to show yet').toBe(false);
  await h.answer('CREATE', aTerminal('a'));
  expect(isOpen()).toBe(true);

  await choose(button('More actions'), 'New terminal on staging');
  expect(h.latestAsk('CREATE').event).toMatchObject({ target: 'devbox' });
});

it('stops what runs in the terminal that is shown, where there is one with a shell', async () => {
  const h = await show();
  expect(button('Stop').disabled).toBe(true);
  await h.listTerminals('a', 'b');
  h.send({ type: 'SHOW_TERMINAL', terminalId: 'b' });
  await settle();
  await pressButton('Stop');
  expect(h.typed()).toEqual([['b', '\x03']]);

  h.tell('terminal', { type: 'terminal.CRASHED', data: { terminalId: 'b', code: 1 } });
  await settle();
  expect(button('Stop').disabled).toBe(true);
});

it('runs a script in the terminal that is shown, which ends a line as its shell does and takes no keys', async () => {
  const h = await show([{ id: 'a', submit: '\r' }]);
  expect(isOpen()).toBe(false);
  for (const time of ['first', 'second']) {
    await pressButton('Run script');
    await pressButton('Dev npm run dev');
    expect(isOpen(), `the ${time} time`).toBe(true);
  }
  expect(h.typed()).toEqual([
    ['a', 'npm run dev\r'],
    ['a', 'npm run dev\r'],
  ]);
  expect(terminalPool.focus).not.toHaveBeenCalled();
});

it('runs a script in a terminal of its own where there is none, or where that is asked for', async () => {
  const h = await show();
  await pressButton('Run script');
  await pressButton('Dev npm run dev');
  expect(h.latestAsk('CREATE').event).toMatchObject({ title: 'Dev' });
  await h.answer('CREATE', aTerminal('a'));
  expect(h.typed()).toEqual([['a', 'npm run dev\n']]);

  await pressButton('Run script');
  await pressButton('Run Dev in a new terminal');
  await h.answer('CREATE', aTerminal('b'));
  expect(h.typed()).toEqual([
    ['a', 'npm run dev\n'],
    ['b', 'npm run dev\n'],
  ]);
});

it('keeps the scripts among the settings of Code', async () => {
  const h = await show();
  await pressButton('Run script');
  await pressButton('Edit scripts');
  await writeIn(input('Command of Dev'), 'npm start');
  input('Command of Dev').dispatchEvent(new Event('change', { bubbles: true }));
  expect(h.settings.updates).toEqual([
    {
      target: { kind: 'feature', featureRef: 'default-setup/code' },
      path: ['terminalScripts'],
      value: [{ ...DEV, command: 'npm start' }],
    },
  ]);
});

it('closes all there were when the person was asked, and none that came since', async () => {
  const answers = [() => false, () => true];
  const h = await show(['a', 'b'], { confirm: () => answers.shift()!() });
  await choose(button('More actions'), 'Close all terminals…');
  expect(h.closed(), 'they said no').toEqual([]);

  answers[0] = () => {
    h.tell('terminal', { type: 'terminal.CREATE' });
    void h.latestAsk('CREATE').answer(aTerminal('c'));
    return true;
  };
  await choose(button('More actions'), 'Close all terminals…');
  expect(h.closed()).toEqual(['a', 'b']);
  const question = { title: 'Close all 2 terminals?', action: 'Close all', danger: true };
  expect(h.questions()).toMatchObject([question, question]);
});

it('offers to close them all where there are any, and asks nothing where the settings say so', async () => {
  const h = await show([], { code: { confirmTerminalClose: false } });
  await openMenu(button('More actions'));
  expect(offered()).toEqual(['Close all terminals']);
  expect(document.querySelector('[role="menuitem"]')?.getAttribute('aria-disabled')).toBe('true');
  await press('Escape');
  await settle();

  await h.listTerminals('a', 'b');
  await choose(button('More actions'), 'Close all terminals');
  expect(h.closed()).toEqual(['a', 'b']);
  expect(h.questions()).toEqual([]);
});

it('offers the parts of source control under source control, and nothing under another panel', async () => {
  const askForMenu = async () => {
    button('Terminal').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await settle();
    return offered();
  };
  const h = await show([], {}, 'commit');
  expect(await askForMenu()).toEqual(['Commits', 'Stashes', 'Worktrees']);
  await press('Escape');
  await settle();
  h.send({ type: 'SELECT_PANEL', panel: 'explorer' });
  await settle();
  expect(await askForMenu()).toEqual([]);
});
