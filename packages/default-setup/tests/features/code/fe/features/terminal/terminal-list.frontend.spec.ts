// The list of terminals beside the one that is shown: what it says of each, and what a person does with them, over the real
// states of Code.
import { expect, it, vi } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import TerminalList from '#features/code/fe/features/terminal/TerminalList.vue';
import { terminalPool } from '#features/code/fe/utils/terminal-pool.ts';
import { press } from '../../../../../_support/page.ts';
import { click } from '../../../../../_support/pointer.ts';
import { buttonOf, choose, menuOf, row, rows, writeIn } from '../../_support/on-screen.ts';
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

/** The list, with three terminals of which the panel shows the first. The person says yes to what they are asked */
async function show(given: PanelGiven = {}) {
  const h = await showPanel('explorer', TerminalList, { confirm: true, ...given });
  await h.listTerminals(
    { id: 'a', title: 'tideline' },
    { id: 'b', title: 'tideline', customTitle: 'server', shell: 'C:\\Windows\\System32\\cmd.exe' },
    { id: 'c', title: 'harbour', shell: '', target: { id: 'devbox', label: 'staging' } },
  );
  h.send({ type: 'SHOW_TERMINAL', terminalId: 'a' });
  await settle();
  vi.mocked(terminalPool.focus).mockClear();
  return {
    ...h,
    /** The ids of those that were asked to be closed, in that order */
    closed: () => h.asksOf('CLOSE').map(({ event }) => event.terminalId),
    /** The questions that were asked before */
    questions: () => h.prompts.confirmations.map(({ title }) => title),
  };
}
const terminal = (name: string) => row('Terminals', name);
const marksOf = (name: string) => [...terminal(name).querySelectorAll('[role="img"]')].map((mark) => mark.getAttribute('aria-label'));
const current = () => rows('Terminals').filter((name) => terminal(name!).getAttribute('aria-current') === 'true');
/** All that there is to say of one, for whoever points at its name */
const saidOf = (name: string) => terminal(name).querySelector('[aria-description]')?.getAttribute('aria-description');
const nameField = () => document.querySelector<HTMLInputElement>('[role="treeitem"] input');

it('calls each what its tab would, and says which one is shown, which runs elsewhere and which is in a tab', async () => {
  const h = await show();
  expect(rows('Terminals')).toEqual(['tideline', 'server', 'harbour']);
  expect(current()).toEqual(['tideline']);
  expect(saidOf('server')).toBe('server · cmd.exe');
  expect(terminal('harbour').textContent).toContain('staging');
  expect(saidOf('harbour')).toBe('harbour · runs on staging');

  h.send({ type: 'OPEN_TERMINAL_IN_TAB', terminalId: 'a' });
  await settle();
  expect(marksOf('tideline')).toEqual(['In a tab']);
  expect(current(), 'the panel shows the next one').toEqual(['server']);
});

it('writes the target only once where the terminal is called by it', async () => {
  const h = await show();
  await h.listTerminals({ id: 'far', title: 'staging', target: { id: 'devbox', label: 'staging' } });
  expect(terminal('staging').textContent!.match(/staging/g)).toHaveLength(1);
  expect(saidOf('staging')).toBe('staging · runs on staging');
});

it('shows the one that is pressed, which has the keys, and in its tab if it is in one', async () => {
  const h = await show();
  click(terminal('server'));
  await settle();
  expect(h.data().panelTerminal).toEqual({ id: 'b', isExpanded: true });
  expect(current()).toEqual(['server']);

  h.send({ type: 'OPEN_TERMINAL_IN_TAB', terminalId: 'c' });
  await h.open('/work/repo/notes.md');
  click(terminal('harbour'));
  await settle();
  expect(h.inFront()).toBe('harbour');
  expect(current(), 'the panel goes on showing its own').toEqual(['server']);
  expect(vi.mocked(terminalPool.focus).mock.calls).toEqual([['b'], ['c']]);
});

it('is walked with the arrows from the one that is shown, and shows the one that Enter is pressed on', async () => {
  const h = await show();
  h.send({ type: 'SHOW_TERMINAL', terminalId: 'b' });
  await settle();
  vi.mocked(terminalPool.focus).mockClear();
  document.querySelector<HTMLElement>('[role="tree"]')!.focus();
  await press('ArrowDown');
  expect(h.data().panelTerminal.id, 'whoever walks past one has not asked for it').toBe('b');
  expect(terminalPool.focus).not.toHaveBeenCalled();
  await press('Enter');
  expect(h.data().panelTerminal.id).toBe('c');
});

it('gives one another name where it stands, and the keys back to its row', async () => {
  const h = await show();
  await menuOf('Terminals', 'server');
  await choose('Rename');
  expect(nameField()?.value).toBe('server');
  await writeIn(nameField(), 'api');
  await press('Enter');
  expect(h.latestAsk('RENAME').event).toMatchObject({ terminalId: 'b', customTitle: 'api' });
  h.tell('terminal', { type: 'terminal.RENAMED', data: { terminalId: 'b', customTitle: 'api' } });
  await settle();
  expect(rows('Terminals')).toEqual(['tideline', 'api', 'harbour']);

  await press('F2');
  await writeIn(nameField(), 'something else');
  await press('Escape');
  await press('F2');
  await writeIn(nameField(), ' ');
  await press('Enter');
  expect(nameField()).toBeNull();
  expect(h.asksOf('RENAME')).toHaveLength(1);
});

it('puts one into a tab, and back into the panel', async () => {
  const h = await show();
  expect(await menuOf('Terminals', 'server')).toEqual(['Open in tab', 'Rename', 'Restart terminal', 'Close terminal…']);
  await choose('Open in tab');
  expect(h.names()).toEqual(['server']);

  expect(await menuOf('Terminals', 'server')).toEqual(['Move to panel', 'Rename', 'Restart terminal', 'Close terminal…']);
  await choose('Move to panel');
  expect(h.names()).toEqual([]);
  expect(current()).toEqual(['server']);
});

it('starts one again', async () => {
  const h = await show();
  await menuOf('Terminals', 'harbour');
  await choose('Restart terminal');
  expect(h.latestAsk('RESTART').event).toMatchObject({ terminalId: 'c' });
});

it('closes one by its cross, from its menu or with Delete, once the person agreed', async () => {
  const answers = [false, true, true, true];
  const h = await show({ confirm: () => answers.shift()! });
  const cross = buttonOf('Terminals', 'server', 'Close terminal…');
  const isTaken = cross.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  expect(isTaken, 'whoever types in another terminal goes on there').toBe(false);
  cross.click();
  await settle();
  expect(h.closed(), 'they said no').toEqual([]);
  const question = { action: 'Close terminal', danger: true };
  expect(h.prompts.confirmations[0], 'the cross of the question is called Close as well').toMatchObject(question);

  buttonOf('Terminals', 'server', 'Close terminal…').click();
  await settle();
  await menuOf('Terminals', 'harbour');
  await choose('Close terminal…');
  click(terminal('tideline'));
  document.querySelector<HTMLElement>('[role="tree"]')!.focus();
  await press('Delete');
  expect(h.closed()).toEqual(['b', 'c', 'a']);
  expect(h.questions()).toEqual([
    'Close terminal “server”?',
    'Close terminal “server”?',
    'Close terminal “harbour”?',
    'Close terminal “tideline”?',
  ]);
});

it('closes one at once where the settings say not to ask', async () => {
  const h = await show({ code: { confirmTerminalClose: false } });
  buttonOf('Terminals', 'server', 'Close terminal').click();
  await settle();
  expect(h.closed()).toEqual(['b']);
  expect(h.questions()).toEqual([]);
});

it('says of one whose shell is gone what became of it, and what helps', async () => {
  const h = await show();
  h.tell('terminal', { type: 'terminal.CRASHED', data: { terminalId: 'a', code: 3 } });
  await settle();
  expect(marksOf('tideline')).toEqual(['The shell exited with code 3. Restart the terminal to use it again.']);
  await h.listTerminals(
    { id: 'signal', customTitle: 'by a signal', exited: { code: null } },
    { id: 'unstarted', customTitle: 'unstarted', exited: { code: null, unreached: true } },
    { id: 'far', customTitle: 'far', target: { id: 'devbox', label: 'staging' }, exited: { code: null, unreached: true } },
  );
  await settle();
  expect(['by a signal', 'unstarted', 'far'].map(marksOf)).toEqual([
    ['The shell was stopped by a signal. Restart the terminal to use it again.'],
    ["The shell couldn't be started. Restart the terminal to try again."],
    ['Not connected to staging. Restart the terminal to connect.'],
  ]);
});
