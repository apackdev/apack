// A terminal failure reaches the user once, through whoever can show it.
//
// A failed ask is answered to the window that asked, which shows it (the terminal panel's machine keeps it as
// `failure`, `fe/features/terminal/state.ts`), and is told to nobody else. Keystrokes are told, not asked, so what goes
// wrong with them is reported: `reportError` reaches the user there, the app turning a system error into a toast.
//
// **Every case here fails over a terminal that does not exist, which is deliberate: it spawns no process.**
// A backend spec in this pack cannot stub the terminal service — `tests/setup.ts` is a setup file and imports
// `pack.ts`, so the real service is in the module graph before any `vi.mock` in a test file registers.
import { describe, expect, it } from 'vitest';
import { startApp, takeSystemErrors } from '@apackdev/tools/testing/harness';

/** The connection the ask arrived on, which is what makes it a window's */
const WINDOW = 'c-main';

describe('a terminal failure', () => {
  it('refuses the window that asked, which shows it, and is reported to nobody else', async () => {
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();

    expect(await app.ask('terminal', 'CLOSE', { terminalId: 'gone' }, { client: WINDOW })).toMatchObject({
      ok: false,
      failure: { kind: 'not-found', message: 'This terminal is no longer open' },
    });
    await app.settle();

    expect(takeSystemErrors(), 'reported as well, the user would be told twice').toEqual([]);
    expect(app.emitted('code'), 'and no other window hears of it').toEqual([]);
  });

  it('says what failed in the refusal, so two failures are not one message', async () => {
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();

    const tab = await app.ask('terminal', 'GET', { terminalId: 'gone' }, { client: WINDOW });
    const keep = await app.ask('terminal', 'KEEP', { terminalId: 'gone', kept: true }, { client: WINDOW });

    expect(tab).toMatchObject({ ok: false, failure: { kind: 'not-found', message: 'This terminal is no longer open' } });
    expect(keep).toMatchObject({ ok: false, failure: { kind: 'not-found', message: "This terminal isn't running" } });
  });

  // Keystrokes are answered by nothing: there are too many of them, and a terminal that is not there is the user's to hear of
  it('is reported for input that went to no terminal', async () => {
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();

    await app.send('terminal', { type: 'INPUT', terminalId: 'gone', data: 'ls\n' }, { client: WINDOW });
    await app.settle();

    const reported = takeSystemErrors();
    expect(reported).toHaveLength(1);
    expect(reported[0]).toMatchObject({
      title: "Couldn't send input to the terminal",
      message: 'This terminal is no longer open',
      operation: 'input',
    });
    expect(app.emitted('code'), 'and nothing is sent to any window').toEqual([]);
  });
});
