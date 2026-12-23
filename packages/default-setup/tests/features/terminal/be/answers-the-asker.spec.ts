// A terminal is announced to every window and opened in the one that asked for it, the backend half of that split: what
// every window hears only names the terminal, which is in the answer alone. What each window does with the two is
// the spec of `code/fe/features/terminal/state.ts`.
//
// The host's terminal service is mocked, so no process is spawned and nothing here is about pty.
import { describe, expect, it } from 'vitest';
import { startApp } from '@apackdev/testing/harness';
import { recordingBroker } from './_support/recording-broker.ts';
import { answered } from '../../../_support/answered.ts';
import { TERMINAL_PALETTES, terminalColors } from '#features/terminal/be/colors.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';
import { services } from '#generated/services.ts';

/**
 * **The host's terminal service is what gets mocked, and that is the only thing that works here.**
 *
 * This file used to `vi.mock('#features/terminal/be/sessions.ts')`, which never applied: `tests/setup.ts`
 * is a setup file and imports `pack-entry.ts`, so the pack's modules are in the graph before a test file's
 * mock registers. The mock was inert and this spec spawned a real pty on every run, passing either way.
 * `mockService` overlays the host service the pack reaches through `services`, which is a seam a test can
 * actually take.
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

    const opened = answered<TerminalInfo>(await app.ask('terminal', { type: 'CREATE', title: 'one' }, { client: WINDOW }));
    await app.settle();

    // The mock is live, which the inert `vi.mock` it replaced never was: a real session would have spawned
    expect(
      broker.opened.map(({ options }) => options),
      'the pack asked the host for a session',
    ).toEqual([
      expect.objectContaining({
        cols: 80,
        rows: 24,
        shell: expect.any(String),
        cwd: expect.any(String),
        colors: terminalColors(TERMINAL_PALETTES.dark),
      }),
    ]);
    expect(opened, 'the answer, which opens it for the asker').toMatchObject({ id: expect.any(String), title: 'one' });
    expect(app.emitted('code'), 'the news, on which every window asks for its list again').toEqual([
      { type: 'terminal.CREATED', data: { terminalId: opened.id } },
    ]);
  });

  // A program that asks the terminal for its colours picks a light or a dark theme from the answer
  it('tells a session the colours of the theme the app is set to', async () => {
    mockTerminalSessions();
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();
    services.settings.set({ kind: 'app' }, ['appearance'], 'light');
    try {
      await app.ask('terminal', { type: 'CREATE', title: 'light' }, { client: WINDOW });
      await app.settle();
      expect(broker.opened.at(-1)!.options.colors).toEqual(terminalColors(TERMINAL_PALETTES.light));
    } finally {
      services.settings.reset({ kind: 'app' });
    }
  });
});
