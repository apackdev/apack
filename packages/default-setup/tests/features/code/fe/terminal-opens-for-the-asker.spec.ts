// A terminal opens in the window that asked for it, and appears in every window's list.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { fakePrompts, fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { terminalState } from '#features/code/fe/features/terminal/state.ts';
import { startMachine } from './_support/asks.ts';

const TERMINAL_REPORTS = ['TERMINALS_CHANGED', 'TERMINAL_CREATED_FOR_WINDOW'] as const;

const running: Array<{ stop(): void }> = [];
function startTerminal() {
  const h = startMachine(terminalState, { reports: TERMINAL_REPORTS });
  running.push(h);
  return h;
}

const prompts = fakePrompts();
beforeEach(() => {
  prompts.notices.length = 0;
  // A terminal is closed without a question here
  startFeTestRuntime({ prompts, settings: fakeSettings({ features: { 'default-setup/terminal': { confirmClose: false } } }) });
});
afterEach(() => {
  for (const h of running.splice(0)) h.stop();
  stopFeTestRuntime();
});

const aTerminal = (id: string) => ({ id, title: id, cwd: '/tmp', submit: '\n' }) as never;
const terminals = (h: ReturnType<typeof startTerminal>) => h.read().data.terminals.map((t) => t.id);

it('asks for the list again on the news, and opens nothing', async () => {
  // This window never asked — it is any other window, which the broadcast also reaches
  const other = startTerminal();

  other.send({ type: 'terminal.CREATED', data: { terminalId: 't-1' } });
  expect(
    other.made.map(({ event }) => event),
    'the news names the terminal; the list is an answer',
  ).toEqual([{ type: 'LIST' }]);
  await other.latestAsk('LIST').answer([aTerminal('t-0'), aTerminal('t-1')]);

  expect(terminals(other)).toEqual(['t-0', 't-1']);
  expect(other.reportsOf('TERMINAL_CREATED_FOR_WINDOW'), 'and nothing is routed into a panel nobody asked about').toEqual([]);
});

it('opens the terminal for the window that asked', async () => {
  const h = startTerminal();
  h.send({ type: 'terminal.CREATE', command: 'echo hi' });

  await h.asksOf('CREATE')[0]!.answer(aTerminal('t-1'));

  expect(h.reportsOf('TERMINAL_CREATED_FOR_WINDOW')).toEqual([
    { type: 'TERMINAL_CREATED_FOR_WINDOW', terminalInfo: aTerminal('t-1'), target: null },
  ]);
  // The command this window typed is run in the terminal this window asked for, and nowhere else
  expect(h.tellsOf('INPUT')).toEqual([
    { to: 'default-setup/terminal', event: expect.objectContaining({ type: 'INPUT', terminalId: 't-1', data: 'echo hi\n' }) },
  ]);
});

it('opens it as a tab when that is what was asked for', async () => {
  const h = startTerminal();
  h.send({ type: 'terminal.CREATE', target: 'tab' });

  await h.asksOf('CREATE')[0]!.answer(aTerminal('t-2'));

  expect(h.reportsOf('TERMINAL_CREATED_FOR_WINDOW')).toEqual([
    { type: 'TERMINAL_CREATED_FOR_WINDOW', terminalInfo: aTerminal('t-2'), target: 'tab' },
  ]);
});

it('leaves the asker with one entry and one open', async () => {
  const h = startTerminal();
  h.send({ type: 'terminal.CREATE', command: 'echo hi' });

  h.send({ type: 'terminal.CREATED', data: { terminalId: 't-3' } });
  await h.asksOf('CREATE')[0]!.answer(aTerminal('t-3'));
  await h.latestAsk('LIST').answer([aTerminal('t-3')]);

  expect(terminals(h)).toEqual(['t-3']);
  expect(h.reportsOf('TERMINAL_CREATED_FOR_WINDOW')).toHaveLength(1);
});

it('opens two terminals asked for together the way each was asked for', async () => {
  const h = startTerminal();

  h.send({ type: 'terminal.CREATE', command: 'build' });
  h.send({ type: 'terminal.CREATE', command: 'test', target: 'tab' });
  expect(h.asksOf('CREATE'), 'two asks under way at once').toHaveLength(2);

  await h.asksOf('CREATE')[1]!.answer(aTerminal('t-test'));
  await h.asksOf('CREATE')[0]!.answer(aTerminal('t-build'));

  // Each command in the terminal its own ask created
  expect(h.tellsOf('INPUT')).toContainEqual({
    to: 'default-setup/terminal',
    event: expect.objectContaining({ terminalId: 't-build', data: 'build\n' }),
  });
  expect(h.tellsOf('INPUT')).toContainEqual({
    to: 'default-setup/terminal',
    event: expect.objectContaining({ terminalId: 't-test', data: 'test\n' }),
  });
  // And the targets likewise: the tab was the second ask's, the panel the first's
  expect(h.reportsOf('TERMINAL_CREATED_FOR_WINDOW')).toEqual([
    { type: 'TERMINAL_CREATED_FOR_WINDOW', terminalInfo: aTerminal('t-test'), target: 'tab' },
    { type: 'TERMINAL_CREATED_FOR_WINDOW', terminalInfo: aTerminal('t-build'), target: null },
  ]);
});

it('holds an intent only while its ask is outstanding, and opens nothing for one that failed', async () => {
  const h = startTerminal();

  h.send({ type: 'terminal.CREATE', command: 'echo hi' });
  expect(h.read().pending.create, 'one ask outstanding').toBe(1);

  await h.asksOf('CREATE')[0]!.answer(aTerminal('t-1'));
  expect(h.read().pending.create, 'settled by the answer').toBe(0);

  h.send({ type: 'terminal.CREATE', command: 'fails' });
  await h.asksOf('CREATE')[1]!.refuse('no shell');
  expect(h.read().pending.create, 'settled by the failure too').toBe(0);
  expect(h.reportsOf('TERMINAL_CREATED_FOR_WINDOW'), 'and nothing was opened for it').toHaveLength(1);
});

it('says at once which of the things it asked for was not done, and why', async () => {
  const { notices } = prompts;
  const h = startTerminal();
  h.send({ type: 'CODE_STARTED' });
  await h.latestAsk('LIST').answer([aTerminal('t-1')]);
  const terminalId = 't-1';
  const REWIND = { terminalId, session: 'r-1', first: 1, last: 9 };
  const failed = async (ask: string, event: Parameters<typeof h.send>[0], kind?: string) => {
    notices.length = 0;
    h.send(event);
    await h.latestAsk(ask).refuse('This is why', kind === undefined ? undefined : { kind });
    expect(notices, ask).toMatchObject([{ kind: 'error', text: 'This is why' }]);
    return notices[0]!.title;
  };
  expect(await failed('LIST', { type: 'terminal.REFRESH_LIST' })).toBe("Couldn't load the terminals");
  expect(await failed('CREATE', { type: 'terminal.CREATE' }, 'limit-reached')).toBe("Couldn't open a terminal");
  expect(await failed('CLOSE', { type: 'terminal.CLOSE', ids: [terminalId] }, 'not-found')).toBe("Couldn't close the terminal");
  // It is closed then, and what ran in it may go on
  expect(await failed('CLOSE', { type: 'terminal.CLOSE', ids: [terminalId] }, 'broker-refused')).toBe("Couldn't end a shell");
  expect(await failed('RESTART', { type: 'terminal.RESTART', terminalId })).toBe("Couldn't restart the terminal");
  expect(await failed('RENAME', { type: 'terminal.RENAME', terminalId, customTitle: 'x' })).toBe("Couldn't rename the terminal");
  expect(await failed('KEEP', { type: 'terminal.KEEP', terminalId, kept: true })).toBe("Couldn't keep the terminal running");
  expect(await failed('KEEP', { type: 'terminal.KEEP', terminalId, kept: false })).toBe(
    "Couldn't set the terminal to stop when apack quits",
  );
  expect(await failed('REWIND', { type: 'terminal.REWIND', terminalId })).toBe("Couldn't open the recording");
  h.send({ type: 'terminal.REWIND', terminalId });
  await h.latestAsk('REWIND').answer(REWIND);
  expect(await failed('REWIND_SEEK', { type: 'terminal.REWIND_SEEK', at: 5 })).toBe("Couldn't go to this time in the recording");
});

it('asks for the list again when a terminal is created while it is being listed', async () => {
  const h = startTerminal();

  h.send({ type: 'CODE_STARTED' });
  h.send({ type: 'terminal.CREATED', data: { terminalId: 't-1' } });
  const [first, second] = h.asksOf('LIST');
  expect(first!.stopped, 'the list from before the news is no longer waited for').toBe(true);

  await second!.answer([aTerminal('t-1')]);
  expect(terminals(h)).toEqual(['t-1']);
});
