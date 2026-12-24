// One line of each of the app's log files, as its writer writes it, read as what was logged.
import { describe, expect, it } from 'vitest';
import { readLogLine } from '../../../src/features/developer/be/log-lines.ts';

const timestamp = '2026-03-04T05:06:07.089Z';
const at = Date.parse(timestamp);
const line = (fields: object) => JSON.stringify({ timestamp, startupId: 'run-1', level: 'info', ...fields });

describe("the server's lines", () => {
  it('say when, how bad, who and what', () => {
    expect(readLogLine(line({ level: 'warn', message: 'Slow', source: 'default-setup/flows', meta: { ms: 0 } }))).toEqual([
      { at, run: 'run-1', level: 'warn', source: 'default-setup/flows', message: 'Slow', data: { ms: 0 } },
    ]);
  });

  it('have no data where there is none to show', () => {
    expect(readLogLine(line({ message: 'Ready', meta: {} }))).toEqual([{ at, run: 'run-1', level: 'info', message: 'Ready' }]);
  });

  it('say why something logged could not be written down', () => {
    expect(readLogLine(line({ message: 'Odd', source: 'x', unserialisable: 'a getter threw' }))[0]?.data).toEqual({
      unserialisable: 'a getter threw',
    });
  });

  it('keep the stack of an error', () => {
    const stack = 'Error: no\n    at run (a.ts:1:2)';
    expect(readLogLine(line({ level: 'error', message: 'no', stack }))[0]).toMatchObject({ level: 'error', stack });
  });
});

describe("a window's lines", () => {
  const fromConsole = (args: unknown[], level = 'info') => line({ level, message: args.map((arg) => JSON.stringify(arg)).join(' '), args });

  it('are what the window reported, not the report as text', () => {
    const args = [{ source: 'shell', message: 'Pack loaded', meta: { packId: 'notes' } }];
    expect(readLogLine(fromConsole(args))).toEqual([
      { at, run: 'run-1', level: 'info', source: 'shell', message: 'Pack loaded', data: { packId: 'notes' } },
    ]);
  });

  it('say a summary once when the report repeats it, and add what the report says beyond it', () => {
    const stack = 'Error: gone\n    at x';
    expect(readLogLine(fromConsole(['Boom', { source: 'renderer', message: 'Boom', stack }], 'error'))[0]).toMatchObject({
      message: 'Boom',
      source: 'renderer',
      stack,
    });
    const preload = ['renderer preload error', { source: 'webContents.preload-error', windowId: 1, message: 'No such file' }];
    expect(readLogLine(fromConsole(preload, 'error'))[0]).toMatchObject({
      message: 'renderer preload error: No such file',
      data: { windowId: 1 },
    });
  });
});

describe("the main process's lines", () => {
  it('have the name in front of them as their source', () => {
    const message = '[API Server]: [default-setup/flows] Started';
    expect(readLogLine(line({ message, args: [message] }))).toEqual([
      { at, run: 'run-1', level: 'info', source: 'API Server', message: '[default-setup/flows] Started' },
    ]);
  });

  it('have none of the colours that the server prints for a terminal', () => {
    const red = (text: string) => `\u001b[31m${text}\u001b[39m`;
    const message = `[API Server]: Sent { to: ${red("'host/developer'")} }`;
    expect(readLogLine(line({ message, args: [message] }))[0]).toMatchObject({ message: "Sent { to: 'host/developer' }" });
    const failed = `${red('Error: no port')}\n    at ${red('listen')} (net.ts:1:2)`;
    expect(readLogLine(line({ message: failed, args: [failed] }))[0]).toMatchObject({
      message: 'Error: no port',
      stack: 'Error: no port\n    at listen (net.ts:1:2)',
    });
  });

  it('keep words that are only a name in brackets', () => {
    expect(readLogLine(line({ message: '[main]', args: ['[main]'] }))[0]).toMatchObject({ message: '[main]' });
  });

  it('show an object that was logged beside the words', () => {
    expect(readLogLine(line({ message: 'Port {"free":3}', args: ['Port', { free: 3 }] }))[0]).toEqual({
      at,
      run: 'run-1',
      level: 'info',
      message: 'Port',
      data: { free: 3 },
    });
  });

  // JSON keeps nothing of an Error, so its line has the stack in its words alone
  it('find an error in the words', () => {
    const stack = 'Error: no port\n    at listen (net.ts:1:2)\n    at start (index.ts:3:4)';
    expect(readLogLine(line({ level: 'error', message: `Failed ${stack}`, args: ['Failed', {}] }))[0]).toEqual({
      at,
      run: 'run-1',
      level: 'error',
      message: 'Failed Error: no port',
      stack: `Failed ${stack}`,
    });
  });
});

describe('a line that is not whole', () => {
  it('is shown as it is, with the time and level it still says', () => {
    const cut = line({ level: 'error', message: 'It went wrong when' }).slice(0, -6);
    expect(readLogLine(cut)).toEqual([{ at, level: 'error', message: cut, isPartial: true }]);
  });

  it('does not take the line written behind it down with it', () => {
    const cut = line({ message: 'The disk is fu' }).slice(0, -9);
    const [first, second, ...others] = readLogLine(cut + line({ message: 'Started again', startupId: 'run-2' }));
    expect(first).toMatchObject({ message: cut, isPartial: true });
    expect(second).toEqual({ at, run: 'run-2', level: 'info', message: 'Started again' });
    expect(others).toEqual([]);
  });

  it.each(['plain words', '42', 'null', '["a"]'])('is taken for text when it was never an entry: %s', (text) => {
    expect(readLogLine(text)).toEqual([{ level: 'info', message: text, isPartial: true }]);
  });
});
