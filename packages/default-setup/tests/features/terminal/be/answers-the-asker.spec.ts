// A terminal is announced to every window and opened in the one that asked for it, the backend half of that split: what
// every window hears only names the terminal, which is in the answer alone. What each window does with the two is
// the spec of `code/fe/features/terminal/state.ts`.
//
// The host's terminal service is mocked, so no process is spawned and nothing here is about pty.
import { describe, expect, it } from 'vitest';
import { startApp } from '@apackdev/tools/testing/harness';
import { recordingBroker } from './_support/recording-broker.ts';
import { answered } from '../../../_support/asks.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';
import { services } from '@apackdev/sdk/services';

/**
 * **The host's terminal service is what gets mocked, and that is the only thing that works here.** `tests/setup.ts`
 * is a setup file and imports `pack.ts`, so the pack's modules are in the graph before a test file's `vi.mock`
 * registers: one of `#features/terminal/be/sessions.ts` would do nothing, and this spec would start a real shell on
 * every run and pass either way. `mockService` overlays the host service the pack reaches through `services`, which is
 * a seam a test can take.
 */
let broker: ReturnType<typeof recordingBroker>;

function mockTerminalSessions() {
  broker = recordingBroker();
}

/** The connection the ask arrived on, which is what makes it a window's */
const WINDOW = 'c-main';

describe('creating a terminal', () => {
  it('answers with the terminal, and tells every window only that there is one more', async () => {
    mockTerminalSessions();
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();

    const opened = await answered<TerminalInfo>(app.ask('terminal', 'CREATE', { title: 'one' }, { client: WINDOW }));
    await app.settle();

    // The mock is live: with a real session this list would be empty
    expect(
      broker.opened.map(({ options }) => options),
      'the pack asked the host for a session',
    ).toEqual([
      expect.objectContaining({
        cols: 80,
        rows: 24,
        shell: expect.any(String),
        cwd: expect.any(String),
      }),
    ]);
    expect(opened, 'the answer, which opens it for the asker').toMatchObject({ id: expect.any(String), title: 'one' });
    expect(app.emitted('code'), 'the news, on which every window asks for its list again').toEqual([
      { type: 'terminal.CREATED', data: { terminalId: opened.id } },
    ]);
  });

  // A terminal answers no question about its colors, so this is all that a program has to choose between a light and a
  // dark theme of its own
  it.each([
    ['light', '0;15'],
    ['dark', '15;0'],
    ['system', '15;0'],
  ] as const)('tells a shell what the text and the ground are drawn in, where the app is set to %s', async (appearance, told) => {
    mockTerminalSessions();
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();
    services.settings.set({ kind: 'app' }, ['appearance'], appearance);
    try {
      await app.ask('terminal', 'CREATE', { title: 'one' }, { client: WINDOW });
      await app.settle();
      expect(broker.opened.at(-1)!.options.env).toMatchObject({ COLORFGBG: told });
    } finally {
      services.settings.reset({ kind: 'app' });
    }
  });
});
