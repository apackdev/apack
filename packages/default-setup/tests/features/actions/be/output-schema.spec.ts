// The actions surface's form sends an action's output schema with its other fields, and `null` for one cleared there
import { expect, it } from 'vitest';
import { startApp } from '@apackdev/testing/harness';
import { actionCommands, actionQueries } from '../../../../src/features/actions/be/repository/index.ts';

it("takes an action's output schema away when an update says so, and leaves it when one does not name it", async () => {
  const app = await startApp({ systems: ['actions'] });
  await app.connect();
  const output = { type: 'object', properties: { summary: { type: 'string' } } };
  const { id } = actionCommands.create({ label: 'Summarize', actionFn: 'return {}', output });

  await app.send('actions', { type: 'UPDATE_ACTION', actionId: id, label: 'Renamed' });
  expect(actionQueries.byId(id)).toMatchObject({ label: 'Renamed', output });

  await app.send('actions', { type: 'UPDATE_ACTION', actionId: id, output: null });
  expect(actionQueries.byId(id)).not.toHaveProperty('output');
});
