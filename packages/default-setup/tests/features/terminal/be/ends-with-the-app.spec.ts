// What the terminals run that ends with the app, which a person is shown before the app starts again.
import { beforeEach, expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { answered } from '../../../_support/asks.ts';
import { aTerminal, running, stopsAfterEach, WINDOW } from './_support/statuses.ts';

stopsAfterEach();

let terminal: Awaited<ReturnType<typeof aTerminal>>;
let says: (...lines: string[]) => Promise<void>;
beforeEach(async () => {
  terminal = await aTerminal();
  const { updates } = running.app!.watchView<string[]>('terminal', 'underWay');
  says = (...lines) => settles(() => expect(updates.at(-1)).toMatchObject({ ok: true, value: lines }));
  await says();
});

const ask = (name: string, args: object) =>
  answered(running.app!.ask('terminal', name, { terminalId: terminal.terminalId, ...args }, { client: WINDOW }));

it('is the command a shell runs, in the terminal as the person calls it, until it is over', async () => {
  await ask('RENAME', { customTitle: 'Deploys' });
  terminal.broker.reportsCommandStarted(terminal.session);
  await says('The terminal “Deploys”: make');
  terminal.broker.reportsCommandFinished(terminal.session);
  await says();
});

it('is no command of a terminal that is kept running without the app', async () => {
  terminal.broker.reportsCommandStarted(terminal.session);
  await says(expect.stringMatching(/: make$/));
  await ask('KEEP', { kept: true });
  await says();
  await ask('KEEP', { kept: false });
  await says(expect.stringMatching(/: make$/));
});

it('is one whose shell didn’t say what it is as well, and none once the shell is gone', async () => {
  const record = { id: 1, command: null, cwd: null, startedMs: null, finishedMs: null, outcome: { kind: 'running' as const } };
  terminal.broker.happens(terminal.session, { kind: 'commandStarted', record });
  await says(expect.stringMatching(/: a command$/));
  terminal.broker.endShell(terminal.session, 1);
  await says();
});
