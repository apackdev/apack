// A flow on a real schedule starts no run once its app has stopped, so none of one test's reaches the next.
//
// It waits to prove that something does *not* happen: the wait is the assertion, and shortening it removes what is checked.
import { expect, it } from 'vitest';
import { startApp } from '@apackdev/tools/testing/harness';
import { settles } from '@apackdev/sdk/testing';
import { services } from '@apackdev/sdk/services';

const EVERY_SECOND = '* * * * * *';
const runs = () => services.runHistory.findRuns();
// oxlint-disable-next-line apack/test-waits -- that a schedule does not tick can only be waited for
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it('starts no run once its app stopped, as the harness stops it after each test', async () => {
  const app = await startApp({ systems: ['flows'] });
  const steps = [{ id: 'tick', type: 'action', code: 'return { ticked: true }' }];
  const made = await app.ask('flows', 'add', {
    document: { label: 'Every second', triggers: [{ id: 'every', on: { schedule: EVERY_SECOND }, steps }] },
  });
  await app.ask('flows', 'setEnabled', { id: made.ok && made.value, enabled: true });
  await settles(() => {
    const [run] = runs();
    expect(run && services.runHistory.tree(run.id)).toMatchObject({ status: 'completed', children: [{ result: { ticked: true } }] });
  });

  await app.stop();

  const before = runs().length;
  await wait(2_200);
  expect(runs()).toHaveLength(before);
  expect(runs().filter(({ status }) => status === 'active')).toEqual([]);
});
