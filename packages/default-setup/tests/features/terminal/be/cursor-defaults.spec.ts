// The cursor default a terminal is given. The settings choose the shape a program's cursor returns to and
// whether it blinks; the broker holds it (`SetCursorDefaults`), so the app's part is to send it at spawn, at
// take-up, and again when the setting changes. Each case reads what the recording broker was sent.
import { afterEach, describe, expect, it } from 'vitest';
import { resetTestData, startApp } from '@apackdev/tools/testing/harness';
import { recordingBroker } from './_support/recording-broker.ts';
import { settingsOf } from '#generated/settings.ts';
import { answered } from '../../../_support/asks.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';

const WINDOW = 'c-main';

async function openATerminal(app: Awaited<ReturnType<typeof startApp>>) {
  const opened = await answered<TerminalInfo>(app.ask('terminal', 'CREATE', { title: 'one' }, { client: WINDOW }));
  await app.settle();
  return opened.id;
}

/** The broker's name for the session a terminal was given, which is what the recording names it by */
const sessionOf = (broker: ReturnType<typeof recordingBroker>) => broker.opened[0]!.id;

describe('the cursor default a terminal is given', () => {
  afterEach(() => resetTestData());

  it('is a bar whose blink is left to programs until a person chooses another', async () => {
    const broker = recordingBroker({ pidBase: 4242 });
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();
    await openATerminal(app);

    expect(broker.cursors).toEqual([{ id: sessionOf(broker), style: 'bar', blink: 'program' }]);
    await app.stop();
  });

  it('is sent to a terminal at spawn, with the settings values', async () => {
    settingsOf('terminal').set({ path: ['cursorStyle'], value: 'underline' });
    settingsOf('terminal').set({ path: ['cursorBlink'], value: 'off' });
    const broker = recordingBroker({ pidBase: 4242 });
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();
    await openATerminal(app);

    expect(broker.cursors, 'the terminal was given its cursor default once, at spawn').toEqual([
      { id: sessionOf(broker), style: 'underline', blink: 'off' },
    ]);
    await app.stop();
  });

  it("sends a blink a person chose as it is, where one left alone is the program's", async () => {
    settingsOf('terminal').set({ path: ['cursorBlink'], value: 'on' });
    const broker = recordingBroker({ pidBase: 4242 });
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();
    await openATerminal(app);

    expect(broker.cursors.at(-1)).toEqual({ id: sessionOf(broker), style: 'bar', blink: 'on' });
    await app.stop();
  });

  it('reaches a terminal that is already open when the setting changes', async () => {
    const broker = recordingBroker({ pidBase: 4242 });
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();
    await openATerminal(app);
    const before = broker.cursors.length;

    settingsOf('terminal').set({ path: ['cursorStyle'], value: 'block' });
    await app.settle();

    expect(broker.cursors.slice(before), 'the open terminal was sent the new style').toContainEqual({
      id: sessionOf(broker),
      style: 'block',
      blink: 'program',
    });
    await app.stop();
  });
});
