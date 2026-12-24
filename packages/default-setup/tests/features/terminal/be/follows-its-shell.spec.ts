// Where a terminal is while its shell runs. The shell says so in a mark before each prompt, which the broker reads out of the
// output, and the terminal follows: the windows are told, it is called after the folder, and it starts there next time.
import { expect, it } from 'vitest';
import type { IdOf } from '@apackdev/sdk/define';
import { terminalQueries } from '#features/terminal/be/repository/index.ts';
import { aTerminal, running, stopsAfterEach, WINDOW } from './_support/statuses.ts';

stopsAfterEach();

const told = () =>
  running
    .app!.emitted('code')
    .filter((event) => event.type === 'terminal.CWD_CHANGED')
    .map((event) => event.data);

/** A terminal, and its shell saying where it is */
async function follow() {
  const { broker, terminalId, session } = await aTerminal();
  return {
    terminalId,
    stored: () => terminalQueries.byId(terminalId as IdOf),
    says: (cwd: string) => broker.happens(session, { kind: 'cwdChanged', cwd }),
    /** The shell says so, and the terminal has followed it there */
    async goes(cwd: string) {
      broker.happens(session, { kind: 'cwdChanged', cwd });
      await running.app!.nextEmit('code', 'terminal.CWD_CHANGED');
    },
  };
}

it('goes along into a folder, is called after it, and says so once', async () => {
  const { terminalId, stored, goes, says } = await follow();
  await goes('/Users/someone/work');
  says('/Users/someone/work');
  await running.app!.settle();
  expect(told()).toEqual([{ terminalId, cwd: '/Users/someone/work', title: 'work' }]);
  expect(stored()).toMatchObject({ cwd: '/Users/someone/work', title: 'work' });
});

it('keeps the name a person gave it', async () => {
  const { terminalId, stored, goes } = await follow();
  await running.app!.ask('terminal', 'RENAME', { terminalId, customTitle: 'Deploys' }, { client: WINDOW });
  await goes('/Users/someone/work');
  expect(told()).toEqual([{ terminalId, cwd: '/Users/someone/work', title: undefined }]);
  expect(stored()).toMatchObject({ customTitle: 'Deploys', title: 'one' });
});

it('is called in every window what its row says a person called it, with nothing in it that is no text', async () => {
  const { terminalId, stored } = await follow();
  await running.app!.ask('terminal', 'RENAME', { terminalId, customTitle: 'Dep\u0007loys' }, { client: WINDOW });
  expect(stored()?.customTitle).toBe('Deploys');
  expect(running.app!.emitted('code').filter((event) => event.type === 'terminal.RENAMED')).toEqual([
    { type: 'terminal.RENAMED', data: { terminalId, customTitle: 'Deploys' } },
  ]);
});

// A mark is a URL, whose path has a slash before the drive, and nothing on Windows opens that
it('has the folder as its own system spells it', async () => {
  const { stored, goes } = await follow();
  await goes('/C:/Users/someone/my project');
  expect(stored()?.cwd).toBe('C:\\Users\\someone\\my project');
});

it('stays where it is when what the shell says is no folder', async () => {
  const { stored, says } = await follow();
  const before = stored();
  says('some/relative/thing');
  await running.app!.settle();
  expect(told()).toEqual([]);
  expect(stored()).toEqual(before);
});
