// Two things follow from a change in what a terminal's programs say they are doing (OSC 7501), neither of which
// is telling a window: the repository is checked when a turn ends, and a flow hears each state a record enters.
//
// Neither answers the program. A record naming a program other than the one in front is drawn as such and
// tells no flow, since a flow acts on what it hears.
import { describe, expect, it } from 'vitest';
import { takeSystemErrors } from '@apackdev/tools/testing/harness';
import { services } from '@apackdev/sdk/services';
import { settles } from '@apackdev/sdk/testing';
import { aTerminal, record, running, sentToSystems, stopsAfterEach } from './_support/statuses.ts';
import { answered } from '../../../_support/asks.ts';

stopsAfterEach();

describe('what follows from a change', () => {
  const checks = (sent: Array<{ type: string }>) => sent.filter((event) => event.type === 'CHECK_FOR_EXTERNAL_CHANGES').length;
  const flowEvents = (sent: Array<{ type: string } & Record<string, unknown>>) =>
    sent.filter((event) => event.type === 'FLOW_EVENT' && event.name === 'terminal.status').map((event) => event.payload);

  it('checks the repository when a record leaves working, as a finished command does', async () => {
    const { broker, session } = await aTerminal();
    const starting = await sentToSystems(async () => {
      broker.happens(session, { kind: 'programStatus', statuses: [record()] });
    });
    expect(checks(starting), 'nothing has ended').toBe(0);

    const ending = await sentToSystems(async () => {
      broker.happens(session, { kind: 'programStatus', statuses: [record({ state: 'done', changed: 2 })] });
    });
    expect(checks(ending)).toBe(1);

    // And when the record goes while it was working: the program exited
    broker.happens(session, { kind: 'programStatus', statuses: [record({ changed: 3 })] });
    const gone = await sentToSystems(async () => {
      broker.happens(session, { kind: 'programStatus', statuses: [] });
    });
    expect(checks(gone)).toBe(1);
  });

  it('tells a flow each state a record enters, with the state it left', async () => {
    const { broker, terminalId, session } = await aTerminal();
    const sent = await sentToSystems(async () => {
      broker.happens(session, { kind: 'programStatus', statuses: [record()] });
      broker.happens(session, { kind: 'programStatus', statuses: [record({ state: 'blocked', kind: 'permission', changed: 2 })] });
      // The same state again, with another figure, is not a state entered
      broker.happens(session, {
        kind: 'programStatus',
        statuses: [record({ state: 'blocked', kind: 'permission', progress: 50, changed: 3 })],
      });
    });
    expect(flowEvents(sent)).toEqual([
      { terminalId, id: '', app: 'codex', state: 'working', kind: null, previous: null },
      { terminalId, id: '', app: 'codex', state: 'blocked', kind: 'permission', previous: 'working' },
    ]);
  });

  it('tells a flow nothing of a record naming a program other than the one in front', async () => {
    const { broker, session } = await aTerminal();
    const sent = await sentToSystems(async () => {
      broker.happens(session, {
        kind: 'programStatus',
        statuses: [
          record({ id: 'forged', state: 'blocked', kind: 'permission', confirmed: 'mismatched' }),
          record({ id: 'windows', state: 'blocked', kind: 'question', confirmed: 'unknown', changed: 2 }),
        ],
      });
    });
    expect(
      flowEvents(sent).map((payload) => (payload as { id: string }).id),
      'where nothing could be compared, it is told',
    ).toEqual(['windows']);
  });

  it('runs a flow that listens, and is no error where none does', async () => {
    const { broker, session } = await aTerminal(['terminal', 'flows']);
    broker.happens(session, { kind: 'programStatus', statuses: [record()] });
    await running.app!.settle();
    expect(services.runHistory.findRuns()).toEqual([]);

    const listens = await answered<string>(
      running.app!.ask('flows', 'add', {
        document: { label: 'Listens', triggers: [{ id: 'on', on: { event: 'terminal.status' }, steps: [] }] },
      }),
    );
    await running.app!.ask('flows', 'setEnabled', { id: listens, enabled: true });
    // The flows hear of one that was turned on a moment later, so the program goes on until one of its turns started it
    let changed = 1;
    await settles(() => {
      broker.happens(session, {
        kind: 'programStatus',
        statuses: [record({ state: changed % 2 === 1 ? 'done' : 'working', changed: ++changed })],
      });
      expect(services.runHistory.findRuns({ flowId: listens })).toContainEqual(
        expect.objectContaining({
          status: 'completed',
          event: { name: 'terminal.status', payload: expect.objectContaining({ app: 'codex', state: 'done', previous: 'working' }) },
        }),
      );
    });
    expect(takeSystemErrors()).toEqual([]);
  });
});
