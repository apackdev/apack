// What a terminal's bell and its program's notification carry to the windows: an id of their own, so that a system
// notification asked for by several windows for the same one is shown once, and two on the same terminal are two.
import { describe, expect, it } from 'vitest';
import { resetTestData, startApp } from '@apackdev/testing/harness';
import { recordingBroker } from './_support/recording-broker.ts';
import { answered } from '../../../_support/answered.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';

const WINDOW = 'c-main';

describe('a bell and a notification are identified where they are emitted', () => {
  it('gives each of two of either on the same terminal an id no other has', async () => {
    const broker = recordingBroker({ pidBase: 4242 });
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();
    const opened = answered<TerminalInfo>(await app.ask('terminal', { type: 'CREATE', title: 'one' }, { client: WINDOW }));
    await app.settle();
    const terminalId = opened.id;
    const session = broker.opened[0]!.id;

    const notification = { kind: 'notification', title: 'Build', body: 'finished' } as const;
    broker.happens(session, { kind: 'bell' });
    broker.happens(session, notification);
    broker.happens(session, { kind: 'bell' });
    broker.happens(session, notification);
    await app.settle();

    const sent = app
      .emitted('code')
      .filter((event) => event.type === 'terminal.BELL' || event.type === 'terminal.NOTIFIED')
      .map((event) => (event as unknown as { data: { terminalId: string; bellId?: string; notificationId?: string } }).data);
    expect(sent.map((one) => one.terminalId)).toEqual([terminalId, terminalId, terminalId, terminalId]);
    expect(new Set(sent.map((one) => one.bellId ?? one.notificationId)).size).toBe(4);
    await app.stop();
    resetTestData();
  });
});
