// What a terminal's bell and its program's notification carry to the windows: an id of their own, so that a system
// notification asked for by several windows for the same one is shown once, and two on the same terminal are two.
import { describe, expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { resetTestData, startApp } from '@apackdev/tools/testing/harness';
import { recordingBroker } from './_support/recording-broker.ts';
import { answered } from '../../../_support/asks.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';

const WINDOW = 'c-main';

describe('a bell and a notification are identified where they are emitted', () => {
  it('gives each of two of either on the same terminal an id no other has', async () => {
    const broker = recordingBroker({ pidBase: 4242 });
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();
    const opened = await answered<TerminalInfo>(app.ask('terminal', 'CREATE', { title: 'one' }, { client: WINDOW }));
    const terminalId = opened.id;
    const session = broker.opened[0]!.id;

    const notification = { kind: 'notification', title: 'Build', body: 'finished' } as const;
    broker.happens(session, { kind: 'bell' });
    broker.happens(session, notification);
    broker.happens(session, { kind: 'bell' });
    broker.happens(session, notification);

    const told = () =>
      app
        .emitted('code')
        .filter((event) => event.type === 'terminal.BELL' || event.type === 'terminal.NOTIFIED')
        .map((event) => (event as unknown as { data: { terminalId: string; bellId?: string; notificationId?: string } }).data);
    await settles(() => expect(told()).toHaveLength(4));
    const sent = told();
    expect(sent.map((one) => one.terminalId)).toEqual([terminalId, terminalId, terminalId, terminalId]);
    expect(new Set(sent.map((one) => one.bellId ?? one.notificationId)).size).toBe(4);
    await app.stop();
    resetTestData();
  });
});
