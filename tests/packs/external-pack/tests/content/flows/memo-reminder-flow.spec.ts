// The pack's scheduled flow, built with default-setup's flow helpers (branch, schedule and the step helpers' typed options)
import { describe, expect, it } from 'vitest';
import { importFlows, importContent, manualClock, startApp } from '@apackdev/testing/harness';
import { action, branch, fire, schedule } from '#generated/flow-helpers.ts';
import { repository } from '#generated/repository.ts';
import memoReminderFlow from '../../../src/content/flows/memo-reminder-flow.ts';

describe('memo reminder flow', () => {
  it('adds the memo on each scheduled tick and branches on the result', async () => {
    // Monday 2026-01-05 08:59:59 local time — 1s before `'0 9 * * 1'`
    const clock = manualClock(new Date(2026, 0, 5, 8, 59, 59).getTime());
    await importContent({ keys: ['actions'] });
    importFlows({ 'Memo Reminder Flow': { root: true, tracks: memoReminderFlow['Memo Reminder Flow'] } });
    const app = await startApp({ systems: ['default-setup/brain', 'host/settings'], clock });
    await app.connect();
    await app.settle();

    clock.advance(1_000);
    await app.settle();

    expect(app.flowSteps('Memo Reminder Flow').map((step) => [step.label, step.status])).toEqual([
      ['add-reminder', 'completed'],
      ['Added?', 'completed'],
      ['reminded', 'completed'],
    ]);
    expect(repository.memoQueries.all().map((memo) => memo.text)).toEqual(['Weekly review']);
  });

  it("types the helpers' options with default-setup's step nodes", () => {
    const misuse = () => [
      // @ts-expect-error params is a record
      action('Memo: Add', { params: 'Weekly review' }),
      // @ts-expect-error fire's scope is local or global
      fire('memo.reminded', { scope: 'everywhere' }),
      // @ts-expect-error a condition's if is an expression string
      branch([{ if: true, steps: [] }]),
      // @ts-expect-error a schedule's exits are step chains
      schedule('0 9 * * 1', [action('Memo: Add')]),
    ];
    expect(misuse).toBeTypeOf('function');
  });
});
